import "./globals.css";
import { siteMetadata, siteJsonLd } from "../lib/seo.mjs";

export const metadata = siteMetadata;
export const viewport = { themeColor: "#464d35" };

export default function Layout({ children }) {
  return (
    <html lang="es-MX">
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd()) }}
        />
        <a className="skip-link" href="#contenido">
          Saltar al contenido
        </a>
        {children}
      </body>
    </html>
  );
}
