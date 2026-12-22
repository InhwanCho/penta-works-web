import { redirect } from "next/navigation";

export default function Page() {
  redirect("/baselines?view=personal");
}
