-- MiniSúper POS — permisos y Row-Level Security.
-- Se aplica después de cada migración (npm run db:migrate) con el usuario dueño.
-- Es idempotente: se puede ejecutar las veces que sea necesario.

-- #region Permisos del usuario de la aplicación (pos_app)
GRANT USAGE ON SCHEMA public TO pos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pos_app;

-- Tablas de solo inserción: historial de precios, movimientos de stock y auditoría.
REVOKE UPDATE, DELETE ON "PriceHistory", "StockMovement", "AuditLog" FROM pos_app;

-- La app no toca la tabla de migraciones.
REVOKE ALL ON "_prisma_migrations" FROM pos_app;
-- #endregion

-- #region Row-Level Security por empresa
-- La API fija app.company_id al inicio de cada transacción (withTenant).
-- Sin ese valor, las consultas no devuelven ni modifican nada.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Branch', 'Terminal', 'Category', 'Supplier', 'Product', 'ProductBarcode',
    'PriceHistory', 'Customer', 'CashSession', 'CashMovement', 'Sale', 'SaleLine',
    'Payment', 'SaleReturn', 'SaleReturnLine', 'Einvoice', 'EinvoiceSequence',
    'StockMovement', 'AuditLog'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO pos_app
         USING ("companyId" = current_setting(''app.company_id'', true))
         WITH CHECK ("companyId" = current_setting(''app.company_id'', true))',
      t
    );
  END LOOP;
END $$;
-- #endregion

-- #region Funciones de sistema (sin tenant)
-- El worker necesita encontrar comprobantes atascados de todas las empresas.
-- SECURITY DEFINER corre como dueño (que no está sujeto a RLS) y solo devuelve ids.
CREATE OR REPLACE FUNCTION app_stuck_einvoices(older_than interval)
RETURNS TABLE (id text, company_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id, e."companyId"
  FROM "Einvoice" e
  WHERE e.status IN ('PENDING', 'SENT')
    AND e."updatedAt" < now() - older_than
  ORDER BY e."createdAt"
  LIMIT 500
$$;

REVOKE ALL ON FUNCTION app_stuck_einvoices(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_stuck_einvoices(interval) TO pos_app;
-- #endregion
