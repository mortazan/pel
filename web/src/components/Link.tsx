// Link بدون پیش‌بارگیری خودکار: با صدها کارت در صفحه، هر بازدید ده‌ها درخواست اضافه به سرور می‌فرستاد.
import NextLink from "next/link";
import type { ComponentProps } from "react";

export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
