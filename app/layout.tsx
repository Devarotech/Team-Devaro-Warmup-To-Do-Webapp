import "./globals.css";
export const metadata = {
  title: "Devaro | My lists",
  description: "Create lists and keep track of your tasks with Devaro.",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
