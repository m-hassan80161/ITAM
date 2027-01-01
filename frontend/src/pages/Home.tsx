import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { AppUser } from "../lib/api";
import { AdminDashboard } from "./AdminDashboard";
import { ManagerDashboard } from "./ManagerDashboard";
import { usePermissions } from "../lib/permissions";

interface HomeProps {
  user: AppUser;
}

export function Home({ user }: HomeProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = usePermissions();
  const canBranches = hasPermission("tickets.assign");
  const canManager = hasPermission("tickets.analytics.view");
  const requestedSection = searchParams.get("section");
  const activeSection = requestedSection === "branches" && canBranches
    ? "branches"
    : requestedSection === "manager" && canManager
      ? "manager"
      : canManager
        ? "manager"
        : "branches";

  useEffect(() => {
    if (requestedSection !== activeSection) {
      setSearchParams({ section: activeSection }, { replace: true });
    }
  }, [activeSection, requestedSection, setSearchParams]);

  return (
    <section className="min-w-0 space-y-6">
      {activeSection === "branches" && canBranches && <AdminDashboard user={user} />}
      {activeSection === "manager" && canManager && <ManagerDashboard user={user} />}
    </section>
  );
}
