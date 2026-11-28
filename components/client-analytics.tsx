"use client"

import { useEffect } from "react"
import dynamic from "next/dynamic"
import type { BeforeSendEvent } from "@vercel/analytics"

/** Load only on the client to avoid SSR/client HTML drift from analytics + metadata streaming. */
const Analytics = dynamic(
  () => import("@vercel/analytics/next").then((m) => m.Analytics),
  { ssr: false }
)

const OPT_OUT_KEY = "va-disable"

/**
 * Keep the owner's own traffic and headless crawlers out of Web Analytics.
 * - Automated browsers (navigator.webdriver, HeadlessChrome UA) are not reported.
 * - /admin pages are never reported.
 * - Visiting /admin once marks this browser as the owner's, so later
 *   front-end browsing from the same browser is not reported either.
 * Undo in the browser console: localStorage.removeItem("va-disable")
 */
function isAutomatedBrowser(): boolean {
  try {
    if (navigator.webdriver) return true
    return /HeadlessChrome|Lighthouse|bot|crawler|spider/i.test(navigator.userAgent)
  } catch {
    return false
  }
}

function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  // Headless/automated browsers (crawlers that run JS) are not real visitors.
  if (isAutomatedBrowser()) return null

  let path = ""
  try {
    path = new URL(event.url).pathname
  } catch {
    return event
  }

  if (path.startsWith("/admin")) {
    try {
      localStorage.setItem(OPT_OUT_KEY, "true")
    } catch {}
    return null
  }

  try {
    if (localStorage.getItem(OPT_OUT_KEY) === "true") return null
  } catch {}

  return event
}

const VISITOR_ID_KEY = "atlas-visitor-id"
const VISITOR_PING_KEY = "atlas-visitor-ping"

// Scroll does not bubble and several pages scroll an inner panel, so these are
// caught in the capture phase; wheel covers the globe, which does not scroll.
const ENGAGED_EVENTS = ["scroll", "wheel", "pointerdown", "keydown", "touchstart"] as const
const ENGAGED_LISTENER = { capture: true, passive: true } as const
const ENGAGED_AFTER_MS = 10_000

/**
 * Record this browser once per UTC day in our own table (see /api/visit), but
 * only once it behaves like a reader: a scroll, click, key press or touch, or
 * ten seconds with the page in view. Scripts that load a page and leave, or
 * render it in a background tab, are not counted.
 */
function recordVisitWhenEngaged(): (() => void) | undefined {
  try {
    const path = window.location.pathname
    if (path.startsWith("/admin")) return
    if (isAutomatedBrowser()) return
    if (localStorage.getItem(OPT_OUT_KEY) === "true") return

    const today = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem(VISITOR_PING_KEY) === today) return

    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      clearTimeout(timer)
      for (const type of ENGAGED_EVENTS) window.removeEventListener(type, onEngaged, ENGAGED_LISTENER)
      document.removeEventListener("visibilitychange", onVisibility)
    }
    function onEngaged() {
      stop()
      sendVisit(path, today)
    }
    function onVisibility() {
      clearTimeout(timer)
      if (document.visibilityState === "visible") timer = setTimeout(onEngaged, ENGAGED_AFTER_MS)
    }

    for (const type of ENGAGED_EVENTS) window.addEventListener(type, onEngaged, ENGAGED_LISTENER)
    document.addEventListener("visibilitychange", onVisibility)
    onVisibility()
    return stop
  } catch {
    return
  }
}

function sendVisit(path: string, today: string) {
  try {
    if (localStorage.getItem(VISITOR_PING_KEY) === today) return
    let id = localStorage.getItem(VISITOR_ID_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(VISITOR_ID_KEY, id)
    }
    localStorage.setItem(VISITOR_PING_KEY, today)
    void fetch("/api/visit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, path }),
      keepalive: true,
    }).catch(() => {})
  } catch {}
}

export function ClientAnalytics() {
  useEffect(recordVisitWhenEngaged, [])
  return <Analytics beforeSend={beforeSend} />
}
