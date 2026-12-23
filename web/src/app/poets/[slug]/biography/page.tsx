import ProfilePage, { profileMetadata, type ProfileProps } from "@/components/pages/ProfilePage";

export const revalidate = 120;
export const generateMetadata = (p: ProfileProps) => profileMetadata("poet", p);
export default function Page(props: ProfileProps) {
  return <ProfilePage {...props} type="poet" />;
}
