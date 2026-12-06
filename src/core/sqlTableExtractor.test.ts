import { describe, expect, it } from 'vitest';
import { tableCruds } from './sqlTableExtractor';

describe('SqlTableExtractor', () => {
  it('subquery table is read not delete', () => {
    const sql = `
                DELETE FROM sales.order_details
                WHERE order_id IN (SELECT id FROM sales.orders WHERE id = ?)
                `;
    const cruds = tableCruds(sql);
    expect(cruds.get('sales.order_details')).toBe('D');
    expect(cruds.get('sales.orders')).toBe('R');
  });

  it('insert select keeps target as create', () => {
    const sql = `
                INSERT INTO order_history (order_id, action)
                SELECT id, 'REGISTER' FROM sales.orders WHERE id = ?
                `;
    const cruds = tableCruds(sql);
    expect(cruds.get('order_history')).toBe('C');
    expect(cruds.get('sales.orders')).toBe('R');
  });
});
