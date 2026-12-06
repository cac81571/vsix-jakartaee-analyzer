import { describe, expect, it } from 'vitest';
import { parseXhtml } from './xhtmlCallParser';

describe('XhtmlCallParser', () => {
  it('extracts actions and ignores comments', () => {
    const xhtml = `
                <html>
                <!-- <h:commandButton action="#{orderBean.ignored}" /> -->
                <f:viewAction action="#{orderBean.init}" />
                <h:commandButton id="searchBtn" value="検索" action="#{orderBean.search}" />
                <p:commandButton value="削除" actionListener="#{orderBean.delete(item.id)}" />
                <h:commandButton value="登録" action="#{orderBean.register}" />
                <h:commandLink value="CSV出力" action="#{legacyReport.export}" />
                <h:commandLink value="詳細へ" action="orderDetail" />
                </html>
                `;
    const bindings = parseXhtml('orderList.xhtml', xhtml);
    expect(bindings).toHaveLength(5);
    expect(
      bindings.some(
        (b) => b.bean === 'orderBean' && b.method === 'search' && b.node.col3 === '検索',
      ),
    ).toBe(true);
    expect(
      bindings.some(
        (b) => b.bean === 'orderBean' && b.method === 'delete' && b.node.col3 === '削除',
      ),
    ).toBe(true);
    expect(bindings.every((b) => b.method !== 'ignored')).toBe(true);
    expect(bindings.every((b) => b.method !== 'orderDetail')).toBe(true);
  });
});
