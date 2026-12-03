import "./globals.css";

export const metadata = {
  title: "Kiln Loader",
  description: "Scan pots, pick a kiln, and optimise your kiln load.",
};

export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
