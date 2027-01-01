import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import type { AppUser, KnowledgeArticle } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { Pencil, Trash2, X } from "lucide-react";

interface KnowledgeArticleDetailProps {
  user: AppUser;
}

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

export function KnowledgeArticleDetail({ user: _user }: KnowledgeArticleDetailProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const stateArticle = (location.state as KnowledgeArticleLocationState | null)?.article;
  const [article, setArticle] = useState<KnowledgeArticle | null>(
    stateArticle?.id === id ? stateArticle : null,
  );
  const [loading, setLoading] = useState(!stateArticle || stateArticle.id !== id);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AttachmentPreview | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editError, setEditError] = useState("");
  const [notice, setNotice] = useState("");
  const [title, setTitle] = useState(stateArticle?.id === id ? stateArticle.title : "");
  const [problem, setProblem] = useState(stateArticle?.id === id ? stateArticle.problem : "");
  const [solution, setSolution] = useState(stateArticle?.id === id ? stateArticle.solution : "");
  const [keywords, setKeywords] = useState(stateArticle?.id === id ? stateArticle.keywords : "");
  const canManageArticle = hasPermission("knowledge.edit");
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
    setPreviewLoadingId(attachmentId);
    try {
      const { data } = await ticketsApi.knowledgeAttachment(article.id, attachmentId);
      setPreview({
        url: createFileUrl(data.fileUrl, data.mimeType),
        fileName: data.fileName,
        mimeType: data.mimeType,
      });
    } catch {
      setError(t("تعذر عرض المرفق.", "Unable to preview this attachment."));
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const beginEdit = () => {
    if (!article) return;
    setTitle(article.title);
    setProblem(article.problem);
    setSolution(article.solution);
    setKeywords(article.keywords);
    setEditError("");
    setNotice("");
    setEditOpen(true);
  };

  const saveArticle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!article) return;
    setSaving(true);
    setEditError("");
    try {
      const { data } = await ticketsApi.knowledgeUpdate(article.id, {
        title: title.trim(),
        problem: problem.trim(),
        solution: solution.trim(),
        keywords: keywords.trim(),
      });
      setArticle(data);
      setEditOpen(false);
      setNotice(t("تم حفظ تعديلات المقال.", "Article changes saved."));
    } catch {
      setEditError(t("تعذر حفظ تعديلات المقال. تحقق من البيانات وحاول مرة أخرى.", "Unable to save article changes. Check the information and try again."));
    } finally {
      setSaving(false);
    }
  };

  const deleteArticle = async () => {
    if (!article) return;
    setDeleting(true);
    setError("");
    try {
      await ticketsApi.knowledgeDelete(article.id);
      navigate("/knowledge-base", {
        state: { notice: t("تم حذف المقال.", "Article deleted.") },
      });
    } catch {
      setError(t("تعذر حذف المقال. أعد المحاولة.", "Unable to delete the article. Please try again."));
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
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
        actions={<>
          {canManageArticle && <>
            <button type="button" onClick={beginEdit} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-800 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {t("تعديل المقال", "Edit article")}
            </button>
            <button type="button" onClick={() => setDeleteOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-300 px-4 py-2 font-medium text-red-800 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t("حذف المقال", "Delete article")}
            </button>
          </>}
          <Link to="/knowledge-base" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50">{t("العودة لقاعدة المعرفة", "Back to Knowledge Base")}</Link>
        </>}
      />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">{notice}</p>}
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
          {article.lastEditedByName && (
            <span>{t("آخر تعديل بواسطة ", "Last edited by ")}{article.lastEditedByName}</span>
          )}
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
                    aria-label={t(`معاينة ${attachment.fileName}`, `Preview ${attachment.fileName}`)}
                    disabled={previewLoadingId === attachment.id}
                    onClick={() => void openAttachment(attachment.id)}
                    className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 py-2 text-start text-sm text-blue-800 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-60"
                  >
                    {previewLoadingId === attachment.id
                      ? t("جارٍ فتح المعاينة...", "Opening preview...")
                      : `${attachment.fileName} · ${formatFileSize(attachment.fileSize)}`}
                  </button>
                </li>
              ))}
            </ul>
            <Pagination {...attachmentPagination} onPage={attachmentPagination.setPage} onPageSize={attachmentPagination.setPageSize} />
          </section>
        )}
        {preview && (
          <section className="space-y-3 border-t border-slate-200 pt-5" aria-label={t("معاينة المرفق", "Attachment preview")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{preview.fileName}</h2>
              <button type="button" onClick={() => setPreview(null)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                <X className="h-4 w-4" aria-hidden="true" />
                {t("إغلاق المعاينة", "Close preview")}
              </button>
            </div>
            <div className="flex min-h-[50vh] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
              {preview.mimeType.startsWith("image/") ? (
                <img src={preview.url} alt={preview.fileName} className="max-h-[70vh] max-w-full object-contain" />
              ) : preview.mimeType.startsWith("video/") ? (
                <video src={preview.url} controls preload="metadata" className="max-h-[70vh] w-full" aria-label={preview.fileName} />
              ) : preview.mimeType === "application/pdf" ? (
                <iframe src={preview.url} title={preview.fileName} className="h-[70vh] w-full rounded-lg border border-slate-200" />
              ) : (
                <p className="text-slate-600">{t("نوع الملف غير مدعوم للمعاينة.", "This file type cannot be previewed.")}</p>
              )}
            </div>
            <a href={preview.url} download={preview.fileName} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 text-sm text-blue-800 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              {t("تنزيل المرفق", "Download attachment")}
            </a>
          </section>
        )}
      </article>
      <Modal
        open={editOpen}
        title={t("تعديل مقال قاعدة المعرفة", "Edit knowledge article")}
        onClose={() => setEditOpen(false)}
        closeDisabled={saving}
        className="max-w-4xl"
      >
        <form onSubmit={(event) => void saveArticle(event)} className="space-y-4">
          <label className="block text-sm font-medium">{t("عنوان الحل", "Article title")}
            <input required minLength={3} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">{t("وصف المشكلة", "Issue description")}
            <textarea required minLength={5} maxLength={10000} rows={4} value={problem} onChange={(event) => setProblem(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">{t("طريقة الحل", "Solution")}
            <textarea required minLength={5} maxLength={10000} rows={6} value={solution} onChange={(event) => setSolution(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">{t("كلمات مفتاحية (اختياري)", "Keywords (optional)")}
            <input maxLength={500} value={keywords} onChange={(event) => setKeywords(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          {editError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{editError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => setEditOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 disabled:opacity-50">{t("إلغاء", "Cancel")}</button>
            <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white disabled:opacity-50">{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save changes")}</button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={deleteOpen}
        title={t("تأكيد حذف المقال", "Confirm article deletion")}
        description={t(
          "سيتم حذف المقال نهائيًا، بما في ذلك مرفقاته. لا يمكن التراجع عن هذا الإجراء.",
          "This article and its attachments will be permanently deleted. This action cannot be undone.",
        )}
        confirmLabel={t("حذف المقال نهائيًا", "Delete article permanently")}
        busy={deleting}
        onConfirm={() => void deleteArticle()}
        onCancel={() => setDeleteOpen(false)}
      />
    </section>
  );
}
