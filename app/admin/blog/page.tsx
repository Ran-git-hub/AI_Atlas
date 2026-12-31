import { getAdminBlogPosts } from "@/lib/data-blog"
import { AdminBlogTable } from "@/components/blog/admin-blog-table"
import { BackToAdminPanel } from "@/components/admin/back-to-admin"
import { requireAdminPage } from "@/lib/admin-session"

export const dynamic = "force-dynamic"

export default async function AdminBlogPage() {
  await requireAdminPage()
  const posts = await getAdminBlogPosts()

  return (
    <main
      className="dark min-h-dvh bg-[#121212] text-[#f5f5f5]"
      style={{ colorScheme: "dark" }}
    >
      <div className="mx-auto max-w-7xl p-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-amber-300/80">
            Admin · Blog management
          </p>
          <BackToAdminPanel />
        </div>
        <AdminBlogTable posts={posts} />
      </div>
    </main>
  )
}
