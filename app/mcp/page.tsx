import { getCachedLatestAtlasDataUpdateCetDisplay } from "@/lib/data"
import { AtlasAppTopRow } from "@/components/atlas-app-top-row"
import { AtlasSiteFooter } from "@/components/atlas-site-footer"
import { pageMetadata } from "@/lib/page-metadata"
import { ShareRow } from "@/components/share-row"
import { absoluteUrl } from "@/lib/site-url"
import { CopyButton } from "./copy-button"
import { ConnectTabs } from "./connect-tabs"

export const revalidate = 86400

const TITLE = "AI Atlas MCP Server"
const DESCRIPTION =
  "Connect Claude, Cursor or any MCP client to AI Atlas and query published AI use cases, Signals and blog posts, with sources."

export const metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/mcp",
})

const ENDPOINT = "https://ai-atlas.app/api/mcp"
const CLAUDE_CODE_CMD = "claude mcp add --transport http ai-atlas https://ai-atlas.app/api/mcp"
const CURSOR_JSON = `{
  "mcpServers": {
    "ai-atlas": { "url": "https://ai-atlas.app/api/mcp" }
  }
}`
const CODEX_CMD = "codex mcp add ai-atlas --url https://ai-atlas.app/api/mcp"
const GEMINI_CMD = "gemini mcp add --scope user --transport http ai-atlas https://ai-atlas.app/api/mcp"
const VSCODE_JSON = `{
  "mcpServers": {
    "ai-atlas": { "type": "http", "url": "https://ai-atlas.app/api/mcp" }
  }
}`
const ANTIGRAVITY_JSON = `{
  "mcpServers": {
    "ai-atlas": { "serverUrl": "https://ai-atlas.app/api/mcp" }
  }
}`

const TOOLS: Array<{ name: string; does: string; example: string }> = [
  {
    name: "search_use_cases",
    does: "Find published AI use cases by keyword, industry, country or date added.",
    example: "Find AI deployments at banks in Europe added since October.",
  },
  {
    name: "get_use_case_detail",
    does: "Read the full write-up of up to three cases, to compare them side by side.",
    example: "Compare these three cases: what did each company build and how?",
  },
  {
    name: "get_atlas_stats",
    does: "See how cases spread across industries and countries, or drill into one industry.",
    example: "Which industries have the most AI use cases, and who leads in insurance?",
  },
  {
    name: "search_signals",
    does: "Search recent AI news items, each with a short AI Atlas take.",
    example: "What did Signals say about AI agents this month?",
  },
  {
    name: "search_blog",
    does: "Find weekly reports and feature articles.",
    example: "Is there a blog post on AI safety?",
  },
  {
    name: "get_blog_post",
    does: "Read a blog post in full, with the links it cites.",
    example: "Summarise the latest weekly report.",
  },
]

const INCLUDED: Array<{ lead: string; rest: string }> = [
  {
    lead: "Only published data.",
    rest: " A use case appears here only after a human has reviewed it, exactly as on the site. Drafts and archived records are never returned.",
  },
  {
    lead: "Sources with every answer.",
    rest: " Each result carries the original source link and its ai-atlas.app page.",
  },
  {
    lead: "Signals cover the latest 200 items,",
    rest: " the same window as the Signals page. Each response states the date range.",
  },
  { lead: "Read-only.", rest: " The server cannot change anything." },
]

const LIMITS: string[] = [
  "Up to 60 requests per minute per IP address. Requests above that get HTTP 429.",
  "Up to 20 results per call.",
  "We log each call (tool name, search terms, client name, country) to see how the server is used. We don't store IP addresses; callers are counted with a hash that changes every month. Logs are kept for 180 days.",
]

const shellPad =
  "mx-auto max-w-7xl p-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]"

function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3">
      <pre className="min-w-0 flex-1 overflow-x-auto text-[13px] leading-relaxed text-slate-100">
        <code className="font-mono">{code}</code>
      </pre>
      <CopyButton text={code} label={label} />
    </div>
  )
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-semibold text-[#f5f5f5]">{children}</h2>
}

export default async function McpPage() {
  const latestDataUpdateCet = await getCachedLatestAtlasDataUpdateCetDisplay()

  return (
    <main className="dark min-h-dvh bg-[#121212] text-[#f5f5f5]" style={{ colorScheme: "dark" }}>
      <div className="border-b border-slate-800 bg-[#121212]">
        <div className={shellPad}>
          <AtlasAppTopRow />
        </div>
      </div>

      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]">
        <section className="space-y-4">
          <h1 className="text-2xl font-bold text-[#f5f5f5]">{TITLE}</h1>
          <ShareRow
            url={absoluteUrl("/mcp")}
            title={TITLE}
            description={DESCRIPTION}
            emailSubject={`AI Atlas: ${TITLE}`}
          />
          <p className="text-pretty text-[15px] leading-relaxed text-slate-300">
            Query AI Atlas from your AI assistant. The MCP server gives Claude, Cursor and other MCP clients
            read-only access to the same published data you see on this site: real-world AI use cases, Signals and
            the blog. Every result links back to its original source and its page on ai-atlas.app.
          </p>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Endpoint</p>
            <CodeBlock code={ENDPOINT} label="Copy endpoint URL" />
          </div>
          <p className="text-sm text-slate-400">Read-only · No sign-up or API key · Streamable HTTP</p>
        </section>

        <section className="space-y-4">
          <Heading>Connect</Heading>
          <ConnectTabs
            tabs={[
              {
                id: "claude-code",
                label: "Claude Code",
                content: <CodeBlock code={CLAUDE_CODE_CMD} label="Copy Claude Code command" />,
              },
              {
                id: "codex",
                label: "Codex",
                content: <CodeBlock code={CODEX_CMD} label="Copy Codex command" />,
              },
              {
                id: "cursor",
                label: "Cursor",
                content: (
                  <div className="space-y-2">
                    <p className="text-sm text-slate-300">
                      Add to <code className="font-mono text-[13px] text-slate-100">.cursor/mcp.json</code>:
                    </p>
                    <CodeBlock code={CURSOR_JSON} label="Copy Cursor config" />
                  </div>
                ),
              },
              {
                id: "gemini-cli",
                label: "Gemini CLI",
                content: <CodeBlock code={GEMINI_CMD} label="Copy Gemini CLI command" />,
              },
              {
                id: "vscode",
                label: "VS Code",
                content: (
                  <div className="space-y-2">
                    <p className="text-sm leading-relaxed text-slate-300">
                      With GitHub Copilot, run <span className="text-slate-100">MCP: Add Server</span> from the
                      Command Palette, choose HTTP and paste the endpoint URL. Or add to{" "}
                      <code className="font-mono text-[13px] text-slate-100">~/.copilot/mcp-config.json</code>:
                    </p>
                    <CodeBlock code={VSCODE_JSON} label="Copy VS Code config" />
                  </div>
                ),
              },
              {
                id: "antigravity",
                label: "Antigravity",
                content: (
                  <div className="space-y-2">
                    <p className="text-sm leading-relaxed text-slate-300">
                      Customizations → Installed → MCP Servers → Add MCP Server, or add to{" "}
                      <code className="font-mono text-[13px] text-slate-100">~/.gemini/config/mcp_config.json</code>:
                    </p>
                    <CodeBlock code={ANTIGRAVITY_JSON} label="Copy Antigravity config" />
                  </div>
                ),
              },
              {
                id: "chatgpt",
                label: "ChatGPT",
                content: (
                  <p className="text-sm leading-relaxed text-slate-300">
                    On chatgpt.com, open Plugins, select + → Add custom MCP server, paste the endpoint URL and choose
                    No authentication.
                  </p>
                ),
              },
              {
                id: "other",
                label: "Other MCP clients",
                content: (
                  <p className="text-sm leading-relaxed text-slate-300">
                    Use the endpoint URL as a remote (Streamable HTTP) server. This works the same way in Windsurf,
                    Cline, OpenCode, Kiro and Zed.
                  </p>
                ),
              },
            ]}
          />
        </section>

        <section className="space-y-4">
          <Heading>What you can ask</Heading>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {TOOLS.map((tool) => (
              <li key={tool.name} className="min-w-0 rounded-lg border border-slate-800 bg-slate-900/50 p-4">
                <p className="break-words font-mono text-sm font-semibold text-[#43cc93]">{tool.name}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{tool.does}</p>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">&ldquo;{tool.example}&rdquo;</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-4">
          <Heading>What&apos;s included</Heading>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300 marker:text-slate-600">
            {INCLUDED.map((item) => (
              <li key={item.lead}>
                <span className="font-semibold text-slate-100">{item.lead}</span>
                {item.rest}
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-4">
          <Heading>Limits and privacy</Heading>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300 marker:text-slate-600">
            {LIMITS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mx-auto mt-8 max-w-7xl px-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]">
        <AtlasSiteFooter latestDataUpdateCet={latestDataUpdateCet} layout="inline" />
      </div>
    </main>
  )
}
