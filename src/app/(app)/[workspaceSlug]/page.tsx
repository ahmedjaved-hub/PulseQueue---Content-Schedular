import { redirect } from "next/navigation";

export default async function WorkspaceRootPage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  redirect(`/${workspaceSlug}/calendar`);
}
