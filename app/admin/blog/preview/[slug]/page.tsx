import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getAdminBlogPostBySlug } from "@/lib/data-blog"
import { requireAdminPage } from "@/lib/admin-session"
import { BlogPostView } from "@/app/blog/[slug]/blog-post-view"

export const metadata: Metadata = {
  title: "Blog preview",
  robots: { index: false, follow: false },
}

/** The full post page for hidden posts too, so an admin can read one before showing it. */
export default async function AdminBlogPreviewPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdminPage()
  const { slug } = await params
  const post = await getAdminBlogPostBySlug(slug)
  if (!post) notFound()
  return <BlogPostView post={post} />
}
