import { Router, Request, Response } from 'express';
import { db } from '../db/database';
import { authenticate } from '../middleware/auth';

const router = Router();

router.get('/', authenticate, (req: Request, res: Response) => {
  const totalProducts = (
    db.prepare('SELECT COUNT(*) as c FROM products WHERE is_active = 1').get() as { c: number }
  ).c;
  const totalWarehouses = (
    db.prepare('SELECT COUNT(*) as c FROM warehouses WHERE is_active = 1').get() as { c: number }
  ).c;
  const stockAgg = db
    .prepare(
      `SELECT COALESCE(SUM(sl.quantity), 0) as total_units,
              COALESCE(SUM(sl.quantity * p.unit_price), 0) as total_value
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id AND p.is_active = 1`
    )
    .get() as { total_units: number; total_value: number };

  const lowStockItems = db
    .prepare(
      `SELECT sl.id, sl.product_id, sl.warehouse_id, sl.quantity, sl.min_quantity, sl.shelf_location,
              p.name as product_name, p.barcode, p.unit,
              w.code as warehouse_code, w.name as warehouse_name
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id AND p.is_active = 1
       JOIN warehouses w ON w.id = sl.warehouse_id AND w.is_active = 1
       WHERE sl.min_quantity > 0 AND sl.quantity <= sl.min_quantity
       ORDER BY (sl.quantity - sl.min_quantity) ASC
       LIMIT 20`
    )
    .all();

  const warehouseBreakdown = db
    .prepare(
      `SELECT w.id, w.code, w.name, w.location, w.manager_name,
              COUNT(DISTINCT CASE WHEN sl.quantity > 0 THEN sl.product_id END) as active_products,
              COALESCE(SUM(sl.quantity), 0) as total_units,
              COALESCE(SUM(sl.quantity * p.unit_price), 0) as total_value,
              SUM(CASE WHEN sl.min_quantity > 0 AND sl.quantity <= sl.min_quantity THEN 1 ELSE 0 END) as low_stock_count
       FROM warehouses w
       LEFT JOIN stock_levels sl ON sl.warehouse_id = w.id
       LEFT JOIN products p ON p.id = sl.product_id AND p.is_active = 1
       WHERE w.is_active = 1
       GROUP BY w.id
       ORDER BY total_value DESC`
    )
    .all();

  const recentMovements = db
    .prepare(
      `SELECT sm.id, sm.movement_type, sm.quantity, sm.document_no, sm.notes, sm.created_at,
              p.name as product_name, p.barcode, p.unit,
              fw.code as from_warehouse_code, tw.code as to_warehouse_code,
              u.full_name as user_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       ORDER BY sm.id DESC
       LIMIT 10`
    )
    .all();

  const todayMovements = (
    db
      .prepare("SELECT COUNT(*) as c FROM stock_movements WHERE date(created_at) = date('now')")
      .get() as { c: number }
  ).c;

  const pendingUsersCount =
    req.user?.role === 'administrator'
      ? (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'pending'").get() as { c: number }).c
      : 0;

  const totalPersons = (
    db.prepare('SELECT COUNT(*) as c FROM persons WHERE is_active = 1').get() as { c: number }
  ).c;
  const assignedUnits = (
    db
      .prepare("SELECT COALESCE(SUM(quantity), 0) as total FROM person_assignments WHERE status = 'active'")
      .get() as { total: number }
  ).total;

  res.json({
    kpis: {
      totalProducts,
      totalWarehouses,
      totalUnits: stockAgg.total_units,
      totalValue: stockAgg.total_value,
      lowStockCount: lowStockItems.length,
      todayMovements,
      pendingUsersCount,
      totalPersons,
      assignedUnits,
    },
    lowStockItems,
    warehouseBreakdown,
    recentMovements,
  });
});

export default router;
