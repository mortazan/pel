import ArtistPage, { artistMetadata, type ArtistProps } from "@/components/pages/ArtistPage";

export const revalidate = 120;
export const generateMetadata = artistMetadata;
export default function Page(props: ArtistProps) {
  return <ArtistPage {...props} role="sokhanran" />;
}
