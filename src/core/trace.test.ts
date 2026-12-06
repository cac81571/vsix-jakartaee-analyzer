import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { beanId, daoId, serviceId, type GraphNode, type Layer } from './model';
import { build } from './projectIndex';
import { filterWithin, forFile, type TraceView } from './trace';

const sampleRoot = path.resolve(__dirname, '../../testdata/jakarta-sample');

function labels(view: TraceView, layer: Layer): Set<string> {
  return new Set(
    (view.layers.get(layer) ?? []).map((n) => `${n.col1}.${n.col2}.${n.col3}`),
  );
}

describe('JakartaTrace + projectIndex', () => {
  it('builds fixture and traces orderList.xhtml', () => {
    const model = build(sampleRoot);
    const xhtml = path.join(sampleRoot, 'src/main/webapp/order/orderList.xhtml');
    const view = forFile(model, xhtml);
    expect(view.anchorLayer).toBe('XHTML');
    expect(labels(view, 'XHTML').size).toBeGreaterThan(0);
    expect([...labels(view, 'BEAN')].some((s) => s.includes('OrderBean') || s.includes('search'))).toBe(
      true,
    );
    expect([...labels(view, 'SERVICE')].some((s) => s.includes('OrderService'))).toBe(true);
    expect(labels(view, 'DAO').size).toBeGreaterThan(0);
    expect(labels(view, 'TABLE').size).toBeGreaterThan(0);
  });

  it('service method filter keeps related chain', () => {
    const model = build(sampleRoot);
    const serviceFile = path.join(sampleRoot, 'src/main/java/com/example/service/OrderService.java');
    const base = forFile(model, serviceFile);
    expect(base.scope.size).toBeGreaterThan(0);
    expect(base.anchorLayer).toBe('SERVICE');

    const findOrders = model.get(serviceId('OrderService', 'findOrders'));
    expect(findOrders).not.toBeNull();
    const filtered = filterWithin(model, base, base, findOrders!);

    expect(labels(filtered, 'SERVICE')).toEqual(labels(base, 'SERVICE'));
    expect(labels(filtered, 'BEAN').size).toBeLessThanOrEqual(labels(base, 'BEAN').size);
    const daos = labels(filtered, 'DAO');
    expect([...daos].some((s) => s.includes('select'))).toBe(true);
    expect([...daos].every((s) => !s.includes('insert'))).toBe(true);
  });

  it('repeated dao selection still shows tables', () => {
    const model = build(sampleRoot);
    const file = path.join(
      sampleRoot,
      'src/main/java/com/example/service/impl/OrderServiceImpl.java',
    );
    const base = forFile(model, file);
    const deleteOrder = model.get(daoId('OrderMapper', 'deleteOrder'))!;
    const deleteDetails = model.get(daoId('OrderMapper', 'deleteDetails'))!;
    expect(deleteOrder).not.toBeNull();
    expect(deleteDetails).not.toBeNull();

    const first = filterWithin(model, base, base, deleteOrder);
    expect((first.layers.get('TABLE') ?? []).length).toBeGreaterThan(0);

    const second = filterWithin(model, base, first, deleteDetails);
    expect((second.layers.get('TABLE') ?? []).length).toBeGreaterThan(0);

    const third = filterWithin(model, base, second, deleteOrder);
    expect((third.layers.get('TABLE') ?? []).length).toBeGreaterThan(0);
  });

  it('inventory service does not pull sibling order service', () => {
    const model = build(sampleRoot);
    const file = path.join(sampleRoot, 'src/main/java/com/example/service/InventoryService.java');
    const view = forFile(model, file);
    const services = labels(view, 'SERVICE');
    expect([...services].some((s) => s.startsWith('InventoryService.'))).toBe(true);
    expect([...services].every((s) => !s.startsWith('OrderService.'))).toBe(true);
  });

  it('xhtml legacy report resolves managed bean chain', () => {
    const model = build(sampleRoot);
    const xhtml = path.join(sampleRoot, 'src/main/webapp/order/orderList.xhtml');
    const view = forFile(model, xhtml);
    expect([...labels(view, 'XHTML')].some((s) => s.includes('legacyReport.export'))).toBe(true);
    expect(
      [...labels(view, 'BEAN')].some(
        (s) => s.includes('LegacyReportBean.export') || s.includes('legacyReport.export'),
      ),
    ).toBe(true);
    expect(
      [...labels(view, 'DAO')].some((s) => s.includes('CustomerDao') || s.includes('findAll')),
    ).toBe(true);
  });

  it('bean selection above service anchor filters xhtml', () => {
    const model = build(sampleRoot);
    const serviceFile = path.join(sampleRoot, 'src/main/java/com/example/service/OrderService.java');
    const base = forFile(model, serviceFile);
    let bean: GraphNode | null = model.get(beanId('OrderBean', 'search'));
    if (!bean) {
      bean = model.get(beanId('orderBean', 'search'));
    }
    expect(bean).not.toBeNull();
    const filtered = filterWithin(model, base, base, bean!);
    expect(labels(filtered, 'SERVICE')).toEqual(labels(base, 'SERVICE'));
    expect(labels(filtered, 'DAO')).toEqual(labels(base, 'DAO'));
  });
});
