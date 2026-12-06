# JakartaEE Analyzer (VS Code)

Trace Jakarta EE call chains across **XHTML → Bean → Service → DAO → Table**.

Ported from the jcode desktop app’s JakartaEE tab. The sidebar uses a standard VS Code **TreeView**.

## Features

- **Analyze Active File** — index the project, show symbols related to the open file
- **Five layers** — XHTML / Bean / Service / DAO / Table groups (`★` marks the analysis anchor)
- **Filter** — select a node to filter upstream/downstream
- **Clear Filter** — restore the file-scoped view
- **Open** — use the inline go-to icon or context menu **Open Node**
- **Assembled SQL** — MyBatis `<include>` / `<where>` / `<trim>` / `<foreach>` are expanded; hover a DAO node for a SQL tooltip; **Show SQL in Editor** / **Copy SQL** from the context menu

## Setup

```bash
npm install
npm run compile
npm test
npm run package
```

## Try it (F5)

1. Open this repo and press **F5**.
2. Open `src/main/webapp/order/orderList.xhtml` in the sample workspace.
3. Open the **JakartaEE** activity-bar view → **Analyze**.
4. Select a Bean method to filter; **Clear Filter** restores the full view.
5. Use **Open Node** on a DAO/Table item to jump to source.

## Install VSIX

```bash
code --install-extension jakartaee-analyzer-0.4.0.vsix
```

## Commands

- `jakartaee.analyzeActiveFile`
- `jakartaee.clearFilter`
- `jakartaee.openNode`
- `jakartaee.showSql` / `jakartaee.copySql` (DAO nodes with SQL)

## Notes

- Analysis uses regex scanners (same approach as jcode), not a Java compiler or CDI container.
- Full-project rescan runs on each Analyze.
