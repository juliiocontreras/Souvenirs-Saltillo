export default function manifest() {
  return {
    name: "Souvenirs Saltillo",
    short_name: "Souvenirs Saltillo",
    description:
      "Regalos personalizados y artículos promocionales en Saltillo, Coahuila.",
    lang: "es-MX",
    start_url: "/",
    display: "standalone",
    background_color: "#fefdfb",
    theme_color: "#464d35",
    icons: [
      {
        src: "/images/brand-mark.png",
        sizes: "96x96",
        type: "image/png",
      },
    ],
  };
}
