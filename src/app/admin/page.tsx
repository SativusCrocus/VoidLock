import { Workspace } from "@/components/Workspace";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/AdminDashboard";
import { TopBar } from "@/components/TopBar";
import { getSession } from "@/lib/session";

export default async function AdminPage() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    redirect("/login");
  }

  return (
    <div className="min-h-screen bg-neutral-950">
      <TopBar
        orgName={session.orgName}
        role={session.role}
        email={session.email}
      />
      <Workspace role={session.role}>
        <AdminDashboard />
      </Workspace>
    </div>
  );
}
