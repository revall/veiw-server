import { useCallback, useMemo } from "react";
import { AgGridReact } from "@ag-grid-community/react";
import { ModuleRegistry } from "@ag-grid-community/core";
import { ServerSideRowModelModule } from "@ag-grid-enterprise/server-side-row-model";
import { RowGroupingModule } from "@ag-grid-enterprise/row-grouping";
import { SideBarModule } from "@ag-grid-enterprise/side-bar";
import { ColumnsToolPanelModule } from "@ag-grid-enterprise/column-tool-panel";
import type { GridReadyEvent, ColDef, GetRowIdParams } from "@ag-grid-community/core";
import { columnDefs } from "../lib/columnDefs";
import type { UseDataWorkerResult } from "../hooks/useDataWorker";
import type { Position } from "../types";

import "@ag-grid-community/styles/ag-grid.css";
import "@ag-grid-community/styles/ag-theme-balham.css";

ModuleRegistry.registerModules([ServerSideRowModelModule, RowGroupingModule, SideBarModule, ColumnsToolPanelModule]);

interface BlotterProps {
  worker: UseDataWorkerResult;
}

export function Blotter({ worker }: BlotterProps) {
  const { datasource, setGridApi } = worker;

  const autoGroupColumnDef = useMemo<ColDef<Position>>(() => ({
    headerName: "Group",
    minWidth: 220,
    resizable: true,
    cellRendererParams: { suppressCount: false },
  }), []);

  const getRowId = useCallback((params: GetRowIdParams<Position>) => String(params.data.id), []);

  const onGridReady = useCallback(
    (event: GridReadyEvent) => {
      setGridApi(event.api);
      event.api.setGridOption("serverSideDatasource", datasource);
    },
    [datasource, setGridApi]
  );

  return (
    <div className="ag-theme-balham" style={{ height: "100%", width: "100%" }}>
      <AgGridReact
        columnDefs={columnDefs}
        autoGroupColumnDef={autoGroupColumnDef}
        rowModelType="serverSide"
        getRowId={getRowId}
        cacheBlockSize={200}
        maxBlocksInCache={10}
        suppressAggFuncInHeader={false}
        onGridReady={onGridReady}
        sideBar={{ toolPanels: ["columns"] }}
      />
    </div>
  );
}
