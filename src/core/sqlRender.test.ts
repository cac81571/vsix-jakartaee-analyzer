import { describe, expect, it } from 'vitest';
import { localFragmentResolver, renderSql } from './sqlRender';

describe('sqlRender', () => {
  it('expands include and where/foreach tags', () => {
    const fragments = new Map<string, string>([
      [
        'cols',
        'o.id, o.customer_id',
      ],
    ]);
    const body = `
      SELECT
      <include refid="cols"/>
      FROM sales.orders o
      <where>
        <if test="id != null">AND o.id = #{id}</if>
        <if test="ids != null">
          AND o.id IN
          <foreach collection="ids" item="x" open="(" separator="," close=")">
            #{x}
          </foreach>
        </if>
      </where>
    `;
    const sql = renderSql(body, 'com.example.dao.OrderMapper', localFragmentResolver(fragments, 'com.example.dao.OrderMapper'));
    expect(sql).toMatch(/o\.id, o\.customer_id/);
    expect(sql).toMatch(/FROM sales\.orders o/i);
    expect(sql).toMatch(/\bWHERE\b/);
    expect(sql).toMatch(/\(/);
    expect(sql).toMatch(/\)/);
    expect(sql.includes('<where')).toBe(false);
    expect(sql.includes('<include')).toBe(false);
  });

  it('applies include property substitution', () => {
    const fragments = new Map<string, string>([['frag', 'SELECT ${col} FROM t']]);
    const body = `
      <include refid="frag">
        <property name="col" value="id"/>
      </include>
    `;
    const sql = renderSql(body, 'ns', localFragmentResolver(fragments, 'ns'));
    expect(sql).toMatch(/SELECT id FROM t/);
  });
});
