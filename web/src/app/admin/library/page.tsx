import Library from "@/components/admin/library/Library";

export const metadata = { title: "مدیریت رسانه" };

export default function LibraryPage() {
  return (
    <div className="lib-page">
      <div className="lib-page-h">
        <h1>مدیریت رسانه</h1>
        <p>همه تصاویر، صوت‌ها، ویدئوها و اسناد سایت در یک جا؛ با پوشه‌بندی، آپلود چندتایی و کشیدن و رها کردن.</p>
      </div>
      <Library mode="manage" />
    </div>
  );
}
