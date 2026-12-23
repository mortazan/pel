import Link from "@/components/Link";
import Avatar from "./Avatar";
import FollowButton from "./FollowButton";

// ردیف کانال زیر عنوان (مثل یوتیوب): آواتار، نام، تعداد دنبال‌کننده و دکمه دنبال‌کردن
export default function ChannelRow({ id, slug, name, avatar, followers }: { id: number; slug: string; name: string; avatar?: string; followers?: number }) {
  return (
    <div className="chan">
      <Link href={`/artists/${slug}`} className="chan-i">
        <Avatar name={name} src={avatar} id={id} size={44} />
        <span><b>{name}</b>{followers !== undefined && <small>{followers.toLocaleString("fa-IR")} دنبال‌کننده</small>}</span>
      </Link>
      <FollowButton type="artist" id={id} next={`/artists/${slug}`} />
    </div>
  );
}
