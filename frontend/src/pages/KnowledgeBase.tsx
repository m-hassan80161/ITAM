import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { KnowledgeArticle } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";

interface KnowledgeBaseLocationState {
  notice?: string | { type: "article-created"; failedUploads: number };
}

export function KnowledgeBase() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const location = useLocation();
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pagination = usePagination(articles, {
    storageKey: "knowledge-base-articles",
    defaultSize: 10,
    resetKey: search,
    queryKey: "knowledgeBase",
  });
  const notice = (location.state as KnowledgeBaseLocationState | null)?.notice;
  const noticeMessage = typeof notice === "string"
    ? notice
    : notice?.type === "article-created"
      ? notice.failedUploads
        ? t(`تم حفظ المقال، لكن تعذر رفع ${notice.failedUploads} مرفق. يمكنك إعادة المحاولة من صفحة المقال.`, `The article was saved, but ${notice.failedUploads} attachment(s) could not be uploaded. You can try again from the article page.`)
        : t("تمت إضافة الحل إلى قاعدة المعرفة.", "The article was added to the knowledge base.")
      : null;

  const loadArticles = useCallback(async (query: string) => {
    setError("");
    setLoading(true);
    try {
      const { data } = await ticketsApi.knowledgeList(query);
      setArticles(data);
    } catch {
      setError(t("تعذر تحميل مقالات قاعدة المعرفة.", "Unable to load knowledge base articles."));
    } finally {
      setLoading(false);
    }
  }, [isEnglish]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadArticles(search), 250);
    return () => window.clearTimeout(timer);
  }, [loadArticles, search]);

  return (
    <section className="space-y-6">
      <PageHeader
        title={t("قاعدة المعرفة", "Knowledge Base")}
        description={t("ابحث عن حلول المشاكل المتكررة وشارك خطوات الحل مع فريق الدعم.", "Find solutions to recurring issues and share them with the support team.")}
        actions={hasPermission("knowledge.create") && (<Link
          to="/knowledge-base/new"
          className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >{t("إضافة مشكلة وحل", "Add an Article")}</Link>)}
      />
      {error && <ErrorState description={error} onRetry={() => void loadArticles(search)} />}
      {noticeMessage && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">{noticeMessage}</p>}

      <label className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <span className="mb-1 block text-sm font-medium">{t("البحث في قاعدة المعرفة", "Search the knowledge base")}</span>
        <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={200} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("ابحث بعنوان المشكلة أو وصفها أو الحل أو الكلمات المفتاحية", "Search by issue title, description, solution, or keywords")} />
      </label>

      {loading ? <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل المقالات...", "Loading articles...")} /></div> : articles.length === 0 ? (
        <EmptyState title={t("لا توجد مقالات مطابقة", "No matching articles")} description={t("جرّب كلمات بحث أخرى أو أضف مقالًا جديدًا.", "Try different search terms or add a new article.")} action={
          hasPermission("knowledge.create") ? (<Link to="/knowledge-base/new" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("إضافة مقال", "Add Article")}</Link>) : undefined
        } />
      ) : (
        <div className="space-y-4" aria-busy={loading}>
          {pagination.pageItems.map((article) => (
            <article key={article.id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <header className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-xl font-semibold">
                  <Link
                    to={`/knowledge-base/${article.id}`}
                    state={{ article }}
                    className="text-slate-900 hover:text-blue-700 hover:underline"
                  >
                    {article.title}
                  </Link>
                </h2>
                <time className="text-sm text-slate-500">{new Date(article.updatedAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</time>
              </header>
              <section>
                <h3 className="font-medium text-slate-800">{t("المشكلة", "Issue")}</h3>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">
                  {article.problem.length > 240 ? `${article.problem.slice(0, 240).trimEnd()}…` : article.problem}
                </p>
              </section>
              {article.keywords && <p className="text-sm text-slate-500">{t("كلمات مفتاحية: ", "Keywords: ")}{article.keywords}</p>}
              <p className="text-xs text-slate-500">{t("أضافه ", "Added by ")}{article.authorName}{article.attachments.length ? ` · ${t(`${article.attachments.length} مرفق`, `${article.attachments.length} attachment(s)`)}` : ""}</p>
              {article.lastEditedByName && (
                <p className="text-xs text-slate-500">
                  {t("آخر تعديل بواسطة ", "Last edited by ")}{article.lastEditedByName}
                </p>
              )}
              <Link
                to={`/knowledge-base/${article.id}`}
                state={{ article }}
                className="inline-flex min-h-11 items-center rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50"
              >
                {t("عرض تفاصيل المشكلة والحل", "View issue and solution")}
              </Link>
            </article>
          ))}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <Pagination
              page={pagination.page}
              pageCount={pagination.pageCount}
              pageSize={pagination.pageSize}
              total={pagination.total}
              from={pagination.from}
              to={pagination.to}
              onPage={pagination.setPage}
              onPageSize={pagination.setPageSize}
            />
          </div>
        </div>
      )}
    </section>
  );
}
