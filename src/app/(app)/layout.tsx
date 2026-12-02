import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAuthSession();
  if (!session) {
    redirect("/");
  }
  if (!session.user.onboarding_completed) {
    redirect("/onboarding");
  }

  return (
    <AppShell
      user={session.user}
      workspace={session.workspace}
      workspaces={session.workspaces}
    >
      {children}
    </AppShell>
  );
}
