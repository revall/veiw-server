# viewserver

Real-time trading positions blotter — ag-Grid Enterprise (SSRM) + Perspective WASM.

## Key Architecture Notes

### Perspective offset/limit

Perspective `View` supports `start_row` / `end_row` on all data-fetch methods, which maps directly to ag-Grid SSRM `getRows`:

```ts
const datasource: IServerSideDatasource = {
  getRows: async (params) => {
    const { startRow, endRow } = params.request;
    const rows = await view.to_arrow({ start_row: startRow, end_row: endRow });
    const lastRow = await view.num_rows();
    params.success({ rowData: rows, rowCount: lastRow });
  }
};
```

Prefer `to_arrow` over `to_json` for large blocks — significantly faster at scale.

In a **grouped view**, `num_rows()` returns the count of visible aggregate rows (not leaf rows) — correct behaviour for SSRM grouped tree pagination.

## See also

- [SPEC.md](./SPEC.md) — full requirements and architecture
- [Perspective docs](https://perspective-dev.github.io/guide/index.html)
