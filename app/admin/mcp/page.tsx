import { headers } from "next/headers"
import { BackToAdminPanel } from "@/components/admin/back-to-admin"
import { McpStatsView } from "@/components/admin/mcp-stats-view"
import { requireAdminPage } from "@/lib/admin-session"
import { getMcpStats } from "@/lib/data-mcp-stats"

export const dynamic = "force-dynamic"

export default async function AdminMcpPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  await requireAdminPage()
  const { all } = await searchParams
  const stats = await getMcpStats(await headers(), all === "1")

  return (
    <main className="dark min-h-dvh bg-[#121212] text-[#f5f5f5]" style={{ colorScheme: "dark" }}>
      <div className="mx-auto max-w-5xl p-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#43cc93]/80">
            Admin · MCP Usage
          </p>
          <BackToAdminPanel />
        </div>
        <h1 className="mb-6 text-2xl font-bold">MCP Usage</h1>

        {!stats ? (
          <p className="rounded-xl border border-[#2f2f2f] bg-[#1c1c1c] p-5 text-sm text-[#8a8a8a]">
            MCP usage is unavailable. Check that the AI_Atlas_Mcp_Calls table exists and
            SUPABASE_SERVICE_ROLE_KEY is set.
          </p>
        ) : (
          <McpStatsView stats={stats} />
        )}
      </div>
    </main>
  )
}
