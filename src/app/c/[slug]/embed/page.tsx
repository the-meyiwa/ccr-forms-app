import { PublicCollectionClient } from "@/components/public/public-collection-client";

export const dynamic = "force-dynamic";

export default async function PublicEmbedPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <PublicCollectionClient slug={slug} embedded />;
}
