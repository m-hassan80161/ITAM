import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppUser } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { useLanguage } from "../lib/locale";
import { PageHeader } from "../components/Ui";

interface KnowledgeArticleCreateProps {
  user: AppUser;
}

const allowedTypes = ["application/pdf", "image/png", "image/jpeg", "video/mp4", "video/webm"];
const maxFileSize = 25 * 1024 * 1024;

export function KnowledgeArticleCreate({ user }: KnowledgeArticleCreateProps) {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [keywords, setKeywords] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const createArticle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      const { data: article } = await ticketsApi.knowledgeCreate({
        title: title.trim(),
        problem: problem.trim(),
        solution: solution.trim(),
        ...(keywords.trim() ? { keywords: keywords.trim() } : {}),
      });

      let failedUploads = 0;
      for (const file of files) {
        try {
          await ticketsApi.knowledgeUpload(article.id, file);
        } catch {
          failedUploads += 1;
        }
      }

      navigate("/knowledge-base", {
        state: {
          notice: { type: "article-created", failedUploads },
        },
      });
    } catch {
      setError(t("تعذر حفظ المقال. تحقق من البيانات وحاول مرة أخرى.", "Unable to save the article. Check the information and try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("إضافة مشكلة وحل", "Add an Article")}
        description={t("وثّق المشكلة وطريقة حلها ليستفيد منها فريق الدعم.", "Document an issue and its solution for the support team.")}
        actions={<Link to="/knowledge-base" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          {t("العودة إلى قاعدة المعرفة", "Back to Knowledge Base")}
        </Link>}
      />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{error}</p>}

      <form onSubmit={createArticle} className="grid gap-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-2">
        <label className="text-sm font-medium md:col-span-2">{t("عنوان الحل", "Article Title")} <span className="text-red-700" aria-hidden="true">*</span>
          <input required minLength={3} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <label className="text-sm font-medium md:col-span-2">{t("وصف المشكلة", "Issue Description")} <span className="text-red-700" aria-hidden="true">*</span>
          <textarea required minLength={5} maxLength={10000} rows={3} value={problem} onChange={(event) => setProblem(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <label className="text-sm font-medium md:col-span-2">{t("طريقة الحل", "Solution")} <span className="text-red-700" aria-hidden="true">*</span>
          <textarea required minLength={5} maxLength={10000} rows={5} value={solution} onChange={(event) => setSolution(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <label className="text-sm font-medium md:col-span-2">{t("كلمات مفتاحية (اختياري)", "Keywords (optional)")}
          <input maxLength={500} value={keywords} onChange={(event) => setKeywords(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("مثال: طابعة، شبكة، كلمة مرور", "e.g. printer, network, password")} />
        </label>
        <label className="text-sm font-medium md:col-span-2">
          {t("مرفقات الحل (PDF أو صورة أو فيديو MP4/WebM، 25MB كحد أقصى لكل ملف)", "Attachments (PDF, image, or MP4/WebM video; up to 25 MB per file)")}
          <input
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.mp4,.webm,application/pdf,image/png,image/jpeg,video/mp4,video/webm"
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? []);
              const invalid = selected.find((file) => !allowedTypes.includes(file.type) || file.size > maxFileSize);
              if (invalid) {
                setError(t("المرفقات المقبولة PDF أو PNG أو JPEG أو MP4 أو WebM، وبحد أقصى 25MB لكل ملف.", "Accepted attachments: PDF, PNG, JPEG, MP4, or WebM, up to 25 MB per file."));
                event.target.value = "";
                setFiles([]);
                return;
              }
              setError("");
              setFiles(selected);
            }}
            className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          />
        </label>
        <p className="text-sm text-slate-500 md:col-span-2">{t("أضاف المقال: ", "Author: ")}{user.fullName}</p>
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <button disabled={saving} className="min-h-11 rounded-lg bg-blue-700 px-5 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60">
            {saving ? t("جارٍ حفظ المقال والمرفقات...", "Saving article and attachments...") : t("حفظ المقال", "Save Article")}
          </button>
          <Link to="/knowledge-base" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("إلغاء", "Cancel")}</Link>
        </div>
      </form>
    </section>
  );
}
