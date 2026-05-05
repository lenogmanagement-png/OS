import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useListContracts } from "@workspace/api-client-react";
import { formatCurrency, formatPercent, formatDate } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, ArrowUp, ArrowDown } from "lucide-react";

export default function ContractsList() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [type, setType] = useState<string>("");

  const { data: contracts = [], isLoading, isFetching } = useListContracts({
    search: search || undefined,
    status: status || undefined,
    type: type || undefined,
  });

  const loading = isLoading || isFetching;

  const columns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: "contractNumber",
      header: "Number",
      cell: ({ row }) => <span className="font-mono text-xs text-muted-foreground">{row.original.contractNumber}</span>,
    },
    {
      accessorKey: "contractName",
      header: "Name",
      cell: ({ row }) => (
        <Link href={`/contracts/${row.original.id}`} className="font-medium hover:underline text-primary">
          {row.original.contractName}
        </Link>
      ),
    },
    {
      accessorKey: "clientVendor",
      header: "Vendor/Client",
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = row.original.status;
        const colors: Record<string, string> = {
          active: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
          pending: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
          completed: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200",
          cancelled: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
          on_hold: "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200",
        };
        return <Badge variant="outline" className={`${colors[s] || ''} border-0 capitalize`}>{s.replace('_', ' ')}</Badge>;
      }
    },
    {
      accessorKey: "contractValue",
      header: () => <div className="text-right">Value</div>,
      cell: ({ row }) => <div className="text-right">{formatCurrency(row.original.contractValue)}</div>,
    },
    {
      id: "budget_actual",
      header: () => <div className="text-right">Budget / Actual</div>,
      cell: ({ row }) => (
        <div className="text-right text-xs">
          <div>{formatCurrency(row.original.budgetAmount)}</div>
          <div className="text-muted-foreground">{formatCurrency(row.original.actualSpend)}</div>
        </div>
      ),
    },
    {
      accessorKey: "variancePercent",
      header: () => <div className="text-right">Variance</div>,
      cell: ({ row }) => {
        const vPct = row.original.variancePercent;
        const isPos = vPct >= 0;
        return (
          <div className={`flex items-center justify-end gap-1 font-medium ${isPos ? 'text-green-600' : 'text-red-600'}`}>
            {isPos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
            {formatPercent(Math.abs(vPct))}
          </div>
        );
      }
    }
  ], []);

  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data: contracts,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 15 } },
  });

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Contracts Directory</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage and monitor all contract financials.</p>
        </div>
        <Button asChild>
          <Link href="/contracts/new">
            <Plus className="w-4 h-4 mr-2" />
            Add Contract
          </Link>
        </Button>
      </div>

      <div className="bg-card border border-border rounded-lg shadow-sm p-4 mb-6 flex flex-wrap items-end gap-4">
        <div className="w-[280px] flex-1 min-w-[200px]">
          <Label className="text-xs mb-1.5 block text-muted-foreground">Search</Label>
          <Input 
            placeholder="Search by name, number or vendor..." 
            value={search} 
            onChange={(e) => setSearch(e.target.value)} 
          />
        </div>
        <div className="w-[180px]">
          <Label className="text-xs mb-1.5 block text-muted-foreground">Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger><SelectValue placeholder="All Statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="on_hold">On Hold</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-[180px]">
          <Label className="text-xs mb-1.5 block text-muted-foreground">Type</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger><SelectValue placeholder="All Types" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="revenue">Revenue</SelectItem>
              <SelectItem value="cost">Cost</SelectItem>
              <SelectItem value="internal">Internal</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="border border-border rounded-md bg-card shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-3">
            <Skeleton className="h-10 w-full" />
            {[...Array(10)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id} onClick={header.column.getToggleSortingHandler()} className="cursor-pointer select-none">
                        <div className="flex items-center gap-1">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {{ asc: " 🔼", desc: " 🔽" }[header.column.getIsSorted() as string] ?? null}
                        </div>
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.length > 0 ? (
                  table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id} className="py-3">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground">
                      No contracts found matching your filters.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            
            {table.getPageCount() > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                <div className="text-sm text-muted-foreground">
                  Showing {table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1} to{" "}
                  {Math.min((table.getState().pagination.pageIndex + 1) * table.getState().pagination.pageSize, table.getFilteredRowModel().rows.length)}{" "}
                  of {table.getFilteredRowModel().rows.length} results
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</Button>
                  <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
