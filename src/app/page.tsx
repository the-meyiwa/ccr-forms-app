import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth";
import { LandingAuthPortal } from "@/components/landing-auth-portal";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getAuthSession();
  if (session) {
    if (!session.user.onboarding_completed) {
      redirect("/onboarding");
    }
    redirect("/dashboard");
  }
  return <LandingAuthPortal />;
}
