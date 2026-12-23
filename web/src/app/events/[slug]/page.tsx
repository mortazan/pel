import CategoryPage, { type CategoryProps } from "@/components/pages/CategoryPage";

export const revalidate = 120;

export default function Page(props: CategoryProps) {
  return <CategoryPage {...props} kind="occasion" />;
}
