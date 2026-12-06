import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { KnowledgeArticle } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { EmptyState, ErrorState, Modal, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";

type KnowledgeArticleLocationState = {
  article?: KnowledgeArticle;
};

type AttachmentPreview = {
  url: string;
  fileName: string;
  mimeType: string;
};

function formatFileSize(size: number) {
  return size >= 1024 * 1024
    ? `${(size / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.ceil(size / 1024)} KB`;
}

function createFileUrl(dataUrl: string, mimeType: string) {
  const [, encoded] = dataUrl.split(",", 2);
  if (!encoded) throw new Error("Invalid knowledge attachment response");
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export function KnowledgeArticleDetail() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id = "" } = useParams();
  const location = useLocation();
  const stateArticle = (location.state as KnowledgeArticleLocationState | null)?.article;
  const [article, setArticle] = useState<KnowledgeArticle | null>(
    stateArticle?.id === id ? stateArticle : null,
  );
  const [loading, setLoading] = useState(!stateArticle || stateArticle.id !== id);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AttachmentPreview | null>(null);
  const attachmentPagination = usePagination(article?.attachments ?? [], {
    storageKey: `knowledge-article-${id}-attachments`,
    defaultSize: 10,
    queryKey: "knowledgeAttachments",
    resetKey: id,
  });

  useEffect(() => {
    if (stateArticle?.id === id) {
      setArticle(stateArticle);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError("");
    ticketsApi.knowledgeList()
      .then(({ data }) => {
        if (!active) return;
        const found = data.find((item) => item.id === id);
        if (found) setArticle(found);
        else setError(t("المقال غير موجود أو غير متاح.", "The article was not found or is unavailable."));
      })
      .catch(() => {
        if (active) setError(t("تعذر تحميل المقال.", "Unable to load the article."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, stateArticle, isEnglish]);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  const openAttachment = async (attachmentId: string) => {
    if (!article) return;
    setError("");
    try {
      const { data } = await ticketsApi.knowledgeAttachment(article.id, attachmentId);
      setPreview({
        url: createFileUrl(data.fileUrl, data.mimeType),
        fileName: data.fileName,
        mimeType: data.mimeType,
      });
    } catch {
      setError(t("تعذر عرض المرفق.", "Unable to preview this attachment."));
    }
  };

  if (loading) return <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل المقال...", "Loading article...")} /></div>;
  if (error && !article) return <ErrorState description={error} onRetry={() => {
    setArticle(null);
    setLoading(true);
    setError("");
    ticketsApi.knowledgeList()
      .then(({ data }) => {
        const found = data.find((item) => item.id === id);
        if (found) setArticle(found);
        else setError(t("المقال غير موجود أو غير متاح.", "The article was not found or is unavailable."));
      })
      .catch(() => setError(t("تعذر تحميل المقال.", "Unable to load the article.")))
      .finally(() => setLoading(false));
  }} />;
  if (!article) return <EmptyState title={t("المقال غير موجود", "Article not found")} />;

  return (
    <section className="space-y-6">
      <PageHeader
        title={article.title}
        description={t("تفاصيل المشكلة وخطوات الحل والمرفقات.", "Issue details, solution steps, and attachments.")}
        actions={<Link to="/knowledge-base" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50">{t("العودة لقاعدة المعرفة", "Back to Knowledge Base")}</Link>}
      />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{error}</p>}
      <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <section>
          <h2 className="text-lg font-semibold">{t("المشكلة", "Issue")}</h2>
          <p className="mt-2 whitespace-pre-wrap text-slate-700">{article.problem}</p>
        </section>
        <section className="border-t border-slate-200 pt-5">
          <h2 className="text-lg font-semibold">{t("طريقة الحل", "Solution")}</h2>
          <p className="mt-2 whitespace-pre-wrap text-slate-700">{article.solution}</p>
        </section>
        {article.keywords && (
          <section className="border-t border-slate-200 pt-5">
            <h2 className="font-semibold">{t("كلمات مفتاحية", "Keywords")}</h2>
            <p className="mt-1 text-slate-600">{article.keywords}</p>
          </section>
        )}
        <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-4 text-sm text-slate-500">
          <span>{t("أضافه ", "Added by ")}{article.authorName}</span>
          <time>{t("آخر تحديث: ", "Updated: ")}{new Date(article.updatedAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</time>
        </footer>
        {article.attachments.length > 0 && (
          <section className="border-t border-slate-200 pt-5">
            <h2 className="mb-3 text-lg font-semibold">{t("المرفقات", "Attachments")}</h2>
            <ul className="flex flex-wrap gap-2">
              {attachmentPagination.pageItems.map((attachment) => (
                <li key={attachment.id}>
                  <button
                    type="button"
                    onClick={() => void openAttachment(attachment.id)}
                    className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 py-2 text-start text-sm text-blue-800 hover:bg-blue-50"
                  >
                    {attachment.fileName} · {formatFileSize(attachment.fileSize)}
                  </button>
                </li>
              ))}
            </ul>
            <Pagination {...attachmentPagination} onPage={attachmentPagination.setPage} onPageSize={attachmentPagination.setPageSize} />
          </section>
        )}
      </article>
      {preview && (
        <Modal
          open={Boolean(preview)}
          title={preview.fileName}
          onClose={() => setPreview(null)}
          className="max-w-5xl"
        >
          <div className="flex min-h-[50vh] items-center justify-center">
            {preview.mimeType.startsWith("image/") ? (
              <img src={preview.url} alt={preview.fileName} className="max-h-[70vh] max-w-full object-contain" />
            ) : preview.mimeType.startsWith("video/") ? (
              <video src={preview.url} controls className="max-h-[70vh] w-full" aria-label={preview.fileName} />
            ) : preview.mimeType === "application/pdf" ? (
              <iframe src={preview.url} title={preview.fileName} className="h-[70vh] w-full rounded-lg border border-slate-200" />
            ) : (
              <p className="text-slate-600">{t("نوع الملف غير مدعوم للمعاينة.", "This file type cannot be previewed.")}</p>
            )}
          </div>
          <a href={preview.url} download={preview.fileName} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 text-sm text-blue-800 hover:bg-blue-50">
            {t("تنزيل المرفق", "Download attachment")}
          </a>
        </Modal>
      )}
    </section>
  );
}
