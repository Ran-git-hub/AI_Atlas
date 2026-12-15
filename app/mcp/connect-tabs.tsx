"use client"

import { useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface ConnectTab {
  id: string
  label: string
  content: ReactNode
}

export function ConnectTabs({ tabs }: { tabs: ConnectTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id)

  return (
    <div>
      <div role="tablist" aria-label="MCP client" className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`mcp-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`mcp-panel-${tab.id}`}
            onClick={() => setActive(tab.id)}
            className={cn(
              "rounded-md border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#43cc93]/40",
              active === tab.id
                ? "border-[#43cc93]/60 bg-[#43cc93]/10 text-[#43cc93]"
                : "border-slate-700 text-slate-300 hover:border-slate-500 hover:text-slate-100",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`mcp-panel-${tab.id}`}
          aria-labelledby={`mcp-tab-${tab.id}`}
          hidden={active !== tab.id}
          className="mt-4 min-w-0"
        >
          {tab.content}
        </div>
      ))}
    </div>
  )
}
