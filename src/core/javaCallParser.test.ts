import { describe, expect, it } from 'vitest';
import { contribute, parseJava } from './javaCallParser';
import { beanId, JakartaModel, serviceId } from './model';

describe('JavaCallParser', () => {
  it('links named bean to injected service calls', () => {
    const source = `
package com.example.web;

import jakarta.inject.Inject;
import jakarta.inject.Named;
import com.example.service.OrderService;

@Named
public class OrderBean {
    @Inject
    private OrderService orderService;

    public void search() {
        orderService.findOrders(customerId);
    }
}
`;
    const info = parseJava('OrderBean.java', source)!;
    expect(info.kind).toBe('BEAN');
    expect(info.named).toBe('orderBean');
    const model = new JakartaModel();
    contribute(model, info);
    const bean = model.get(beanId('OrderBean', 'search'));
    expect(bean).not.toBeNull();
    expect(model.get(beanId('orderBean', 'search'))).not.toBeNull();
    expect(model.get(serviceId('OrderService', 'findOrders'))).not.toBeNull();
  });

  it('ignores string literal lookalikes', () => {
    const source = `
@Named
public class OrderBean {
    @Inject OrderService orderService;
    public void search() {
        String s = "orderService.findOrders(";
        orderService.findOrders(1);
    }
}
`;
    const info = parseJava('OrderBean.java', source)!;
    const model = new JakartaModel();
    contribute(model, info);
    const edges = model.edges().filter(
      (e) => e.from.key.includes('search') && e.to.key.includes('findOrders'),
    );
    expect(edges.length).toBe(1);
  });
});
