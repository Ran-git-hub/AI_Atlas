import { notFound } from "next/navigation"
import { getBlogPostBySlug } from "@/lib/data-blog"
import { isWeeklyBlogPost } from "@/lib/types-blog"
import { pageMetadata } from "@/lib/page-metadata"
import { viewFingerprint } from "@/lib/view-fingerprint"
import { BlogPostView, getRelatedCards } from "./blog-post-view"

/** Rendered on first visit, then served from the cache instead of per request. */
export async function generateStaticParams() {
  return []
}
export const revalidate = 1296000

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await getBlogPostBySlug(slug)
  if (!post) return { title: "Post Not Found — AI Atlas" }
  const metadata = pageMetadata({
    title: `${post.title} — AI Atlas Blog`,
    description: post.summary || post.title,
    path: `/blog/${encodeURIComponent(slug)}`,
    type: "article",
  })
  if (isWeeklyBlogPost(post) || post.relatedCaseIds.length === 0) return metadata
  const cards = await getRelatedCards(post.slug, post.relatedCaseIds)
  return { ...metadata, other: { "atlas-view": viewFingerprint(cards) } }
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await getBlogPostBySlug(slug)

  if (!post) {
    notFound()
  }

  return <BlogPostView post={post} />
}
