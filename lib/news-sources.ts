/**
 * One display name per publisher or person: no channel ("on X", "podcast"),
 * no role in brackets, no guest names, no "via". The news pipeline is asked to
 * write names this way; this guards the site against rows that do not.
 * Brand names that contain "Podcast" (Lenny's Podcast) are left as they are.
 */
const SOURCE_ALIASES: Record<string, string> = {
  "Box CEO Aaron Levie": "Aaron Levie",
  "Vercel CEO": "Guillermo Rauch",
  Steipete: "Peter Steinberger",
  trq212: "Thariq",
  "Thibaut Sottiaux": "Thibault Sottiaux",
  "Shawn Wang": "Swyx",
  swyx: "Swyx",
  "Claude AI": "Claude",
  "Anthropic Claude": "Claude",
  "Claude Blog": "Claude",
  "claude.dev Blog": "Claude",
  "Anthropic Blog": "Claude",
  "Anthropic Engineering": "Anthropic",
  "Anthropic Research": "Anthropic",
  "Anthropic research": "Anthropic",
  "Anthropic Alignment": "Anthropic",
  "Anthropic Institute": "Anthropic",
  "The Anthropic Institute": "Anthropic",
  DeepMind: "Google DeepMind",
  "Google Cloud Tech": "Google Cloud",
  "Microsoft Blog": "Microsoft",
  "NVIDIA Blog": "NVIDIA",
  "OpenAI Developers Blog": "OpenAI",
  Kimi: "Moonshot AI",
  McKinsey: "McKinsey & Company",
  "The Circuit": "Bloomberg",
  "Ars Technica AI": "Ars Technica",
  "VentureBeat AI": "VentureBeat",
  "MIT Technology Review AI": "MIT Technology Review",
  TLDR: "TLDR Tech",
  officechai: "OfficeChai",
  "Dan Shapiro's Blog": "Dan Shapiro",
  "No Priors Podcast": "No Priors",
  "The MAD Podcast with Matt Turck": "The MAD Podcast",
}

export function canonicalSourceName(raw: string): string {
  const name = raw.trim()
  if (!name) return name

  const show = name.match(/^(AI & I by Every|No Priors|Latent Space)\s*[—/(]/)
  if (show) return show[1]
  if (/\bon AI & I\b/.test(name)) return "AI & I by Every"
  if (name.endsWith("— MAD Podcast")) return "The MAD Podcast"
  if (name.endsWith("on Lenny's Podcast")) return "Lenny's Podcast"
  if (/^Anthropic \(Claude( on X)?\)( on X)?$/.test(name)) return "Claude"

  const cleaned = name
    .replace(/ via .+$/, "")
    .replace(/\s+on (X|Substack)$/, "")
    .replace(/\s*\([^)]*\)$/, "")
    .replace(/\s+podcast$/, "")
    .trim()

  return SOURCE_ALIASES[cleaned] ?? (cleaned || name)
}
