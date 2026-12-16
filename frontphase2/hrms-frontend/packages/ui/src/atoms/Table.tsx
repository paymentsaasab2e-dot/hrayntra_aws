"use client"

import * as React from "react"
import { cn } from "../utils"

/**
 * Phase 2 Leads / People table layout — ice header gradient, Inter body,
 * soft row dividers inside `.hry-table-shell`.
 */

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { variant?: 'card' | 'embedded' }
>(({ className, variant = 'embedded', ...props }, ref) => (
  <div
    className={cn(
      "relative w-full overflow-x-auto ph2-table-body-scroll",
      variant === 'card' && "hry-table-shell",
      className
    )}
  >
    <table
      ref={ref}
      className="w-max min-w-full caption-bottom border-collapse text-left"
      style={{ fontFamily: 'Inter, "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif' }}
      {...props}
    />
  </div>
))
Table.displayName = "Table"

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={cn(
      "sticky top-0 z-[1] border-b border-indigo-100/50 [&_tr]:border-b-0",
      className
    )}
    {...props}
  />
))
TableHeader.displayName = "TableHeader"

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("divide-y divide-slate-100/80 bg-white/60 [&_tr:last-child]:border-0", className)}
    {...props}
  />
))
TableBody.displayName = "TableBody"

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b border-slate-100/80 transition-colors",
      "hover:bg-[#eef2ff]/55 data-[state=selected]:bg-[#eef2ff]/80",
      className
    )}
    {...props}
  />
))
TableRow.displayName = "TableRow"

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "px-3 py-2.5 text-left align-middle whitespace-nowrap first:pl-4 sm:px-4 sm:first:pl-5 sm:py-3",
      "text-[0.6875rem] font-bold uppercase tracking-[0.06em] text-indigo-950/70",
      className
    )}
    {...props}
  />
))
TableHead.displayName = "TableHead"

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "px-3 py-3 align-middle text-[13px] font-normal leading-snug text-slate-800 whitespace-nowrap first:pl-4 sm:px-4 sm:py-3.5 sm:first:pl-5",
      className
    )}
    {...props}
  />
))
TableCell.displayName = "TableCell"

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell }
