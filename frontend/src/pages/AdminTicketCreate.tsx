import { Link } from "react-router-dom";
import { AppUser } from "../lib/api";
import { AdminTicketIntakeForm } from "../components/AdminTicketIntakeForm";
import { useLanguage } from "../lib/locale";
import { PageHeader } from "../components/Ui";

interface AdminTicketCreateProps {
  user: AppUser;
}

export function AdminTicketCreate({ user }: AdminTicketCreateProps) {
  const { isEnglish } = useLanguage();

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={isEnglish ? "Create a New Ticket" : "فتح تذكرة جديد"}
        description={isEnglish
          ? "Register an employee problem report with structured intake details."
          : "سجّل بلاغ مشكلة من أحد الموظفين ببيانات منظمة."}
        actions={<Link to="/admin/tickets" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          {isEnglish ? "Back to the ticket log" : "العودة إلى سجل التذاكر"}
        </Link>}
      />
      <AdminTicketIntakeForm user={user} />
    </section>
  );
}
