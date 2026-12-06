import { describe, expect, it } from 'vitest';
import { parseMyBatisXml } from './myBatisXmlParser';

describe('MyBatisXmlParser', () => {
  it('extracts tables and crud with includes', () => {
    const xml = `
                <?xml version="1.0" encoding="UTF-8"?>
                <mapper namespace="com.example.dao.OrderMapper">
                    <sql id="orderFrom">
                        FROM sales.orders o
                        INNER JOIN sales.customers c ON c.id = o.customer_id
                    </sql>
                    <select id="selectByCustomer" resultType="com.example.entity.Order">
                        SELECT o.id
                        <include refid="orderFrom"/>
                        WHERE o.customer_id = #{customerId}
                    </select>
                    <insert id="insertOrder">
                        INSERT INTO sales.orders (id, customer_id) VALUES (#{id}, #{customerId})
                    </insert>
                    <update id="deleteOrder">
                        UPDATE sales.orders SET deleted = 1 WHERE id = #{id}
                    </update>
                    <delete id="deleteDetails">
                        DELETE FROM sales.order_details
                        WHERE order_id IN (SELECT id FROM sales.orders WHERE id = #{orderId})
                    </delete>
                </mapper>
                `;
    const statements = parseMyBatisXml('OrderMapper.xml', xml);
    expect(statements).toHaveLength(4);

    const select = statements.find((s) => s.id === 'selectByCustomer')!;
    expect(select.crud).toBe('R');
    expect(select.tables.has('sales.orders')).toBe(true);
    expect(select.tables.has('sales.customers')).toBe(true);
    expect(select.sql).toMatch(/FROM sales\.orders o/i);
    expect(select.sql).toMatch(/INNER JOIN sales\.customers/i);
    expect(select.daoNode.sql).toBe(select.sql);
    expect(select.sql.includes('<include')).toBe(false);

    const insert = statements.find((s) => s.id === 'insertOrder')!;
    expect(insert.crud).toBe('C');
    expect(insert.tables.has('sales.orders')).toBe(true);

    const update = statements.find((s) => s.id === 'deleteOrder')!;
    expect(update.crud).toBe('U');

    const del = statements.find((s) => s.id === 'deleteDetails')!;
    expect(del.crud).toBe('D');
    expect(del.tables.has('sales.order_details')).toBe(true);
    expect(del.tables.has('sales.orders')).toBe(true);
    const deleteCruds = Object.fromEntries(del.tableNodes.map((n) => [n.col1, n.col2]));
    expect(deleteCruds['sales.order_details']).toBe('D');
    expect(deleteCruds['sales.orders']).toBe('R');

    const daoLabels = new Set(statements.map((s) => `${s.daoNode.col1}.${s.daoNode.col2}`));
    expect(daoLabels.has('OrderMapper.selectByCustomer')).toBe(true);
  });
});
