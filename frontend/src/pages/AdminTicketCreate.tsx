import { Link, useNavigate } from "react-router-dom";
import { AppUser } from "../lib/api";
import { TicketForm } from "../components/TicketForm";
import { useLanguage } from "../lib/locale";
import { PageHeader } from "../components/Ui";

interface AdminTicketCreateProps {
  user: AppUser;
}

export function AdminTicketCreate({ user }: AdminTicketCreateProps) {
  const navigate = useNavigate();
  const { isEnglish } = useLanguage();

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={isEnglish ? "Create a New Ticket" : "فتح تذكرة جديد"}
        description={isEnglish ? "Create a support ticket on behalf of an employee." : "أنشئ طلب دعم نيابةً عن أحد الموظفين."}
        actions={<Link to="/admin/tickets" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          {isEnglish ? "Back to the ticket log" : "العودة إلى سجل التذاكر"}
        </Link>}
      />
      <TicketForm
        callTicketMode
        branch={user.branch ?? ""}
        showBranch={user.role === "SUPER_ADMIN"}
        allowCatalogCreate={user.role === "ADMIN" || user.role === "SUPER_ADMIN"}
        allowBranchCreate={user.role === "SUPER_ADMIN"}
        onCreated={async () => navigate("/admin/tickets")}
      />
    </section>
  );
}
