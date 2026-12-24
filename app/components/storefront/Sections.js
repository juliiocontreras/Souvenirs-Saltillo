"use client";
import { useEffect, useState } from "react";
import Icon, { Wordmark } from "./Icons";
import { categoryHref } from "../../../packages/core/storefront.mjs";
import { whatsappContactUrl } from "../../../packages/core/contact.mjs";
const heroSlides = [
  {
    src: "/images/backpack-hero",
    alt: "Mochila beige con correas verde olivo y un sol bordado en dorado.",
    width: 2172,
    height: 724,
  },
  {
    src: "/images/hero-slide-mug",
    alt: "Persona tomando de una taza beige con banda oliva y sol dorado.",
    width: 2736,
    height: 912,
  },
  {
    src: "/images/hero-slide-tee",
    alt: "Persona con playera crema bordada y gorra beige.",
    width: 2736,
    height: 912,
  },
  {
    src: "/images/hero-slide-giftset",
    alt: "Persona ofreciendo una caja de regalo con listón oliva y una bolsa de tela con sol dorado.",
    width: 2736,
    height: 912,
    // La caja va a la izquierda del modelo; sin esto el recorte móvil
    // (95% en CSS) la deja pegada al borde izquierdo del cuadro.
    position: "72% 47%",
  },
];
export function Hero({ onCategory }) {
  const [index, setIndex] = useState(0);
  // Solo la primera foto carga al abrir; las demás diapositivas entran
  // cuando les toca (o 3 s antes de su turno), no las 4 de golpe: al estar
  // apiladas en el hero, loading="lazy" no las frenaba.
  const [loadedSlides, setLoadedSlides] = useState(() => new Set([0]));
  const markLoaded = (slideIndex) =>
    setLoadedSlides((current) =>
      current.has(slideIndex) ? current : new Set(current).add(slideIndex),
    );
  const [paused, setPaused] = useState(false);
  const total = heroSlides.length;
  useEffect(() => {
    if (paused) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setIndex((current) => (current + 1) % total);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused, total]);
  const goTo = (next) => {
    const target = ((next % total) + total) % total;
    markLoaded(target);
    setIndex(target);
  };
  useEffect(() => {
    markLoaded(index);
    const timer = window.setTimeout(
      () => markLoaded((index + 1) % total),
      3000,
    );
    return () => window.clearTimeout(timer);
  }, [index, total]);
  return (
    <>
      <section
        className="sf-hero"
        aria-labelledby="hero-title"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <div
          className="sf-hero-slides"
          aria-roledescription="carrusel"
          aria-label="Souvenirs destacados"
        >
          {heroSlides.map((slide, slideIndex) => (
            <img
              key={slide.src}
              className={
                "sf-hero-photo" + (slideIndex === index ? " is-active" : "")
              }
              src={
                loadedSlides.has(slideIndex)
                  ? slide.src + "-1600.webp"
                  : undefined
              }
              srcSet={
                loadedSlides.has(slideIndex)
                  ? `${slide.src}-828.webp 828w, ${slide.src}-1600.webp 1600w`
                  : undefined
              }
              sizes="100vw"
              alt={slide.alt}
              decoding="async"
              width={slide.width}
              height={slide.height}
              style={
                slide.position
                  ? { objectPosition: slide.position }
                  : undefined
              }
              fetchPriority={slideIndex === 0 ? "high" : undefined}
              loading={slideIndex === 0 ? undefined : "lazy"}
              aria-hidden={slideIndex === index ? undefined : true}
            />
          ))}
          <div className="sf-hero-controls">
            <button
              type="button"
              className="sf-hero-arrow"
              aria-label="Diapositiva anterior"
              onClick={() => goTo(index - 1)}
            >
              <Icon name="chevron-left" size={20} />
            </button>
            <div
              className="sf-hero-dots"
              role="group"
              aria-label="Elegir diapositiva"
            >
              {heroSlides.map((slide, slideIndex) => (
                <button
                  key={slide.src}
                  type="button"
                  className={
                    "sf-hero-dot" +
                    (slideIndex === index ? " is-active" : "")
                  }
                  aria-label={`Ir a la diapositiva ${slideIndex + 1} de ${total}`}
                  aria-current={slideIndex === index ? true : undefined}
                  onClick={() => goTo(slideIndex)}
                />
              ))}
            </div>
            <button
              type="button"
              className="sf-hero-arrow"
              aria-label="Diapositiva siguiente"
              onClick={() => goTo(index + 1)}
            >
              <Icon name="chevron-right" size={20} />
            </button>
          </div>
        </div>
        <div className="sf-container sf-hero-inner">
          <div className="sf-hero-copy">
            <h1 id="hero-title">
              Hay detalles
              <br />
              <em>que lo dicen todo.</em>
            </h1>
            <p>
              Regalos, detalles personalizados y recuerdos para celebrar a
              quienes más quieres.
            </p>
            <div className="sf-hero-actions">
              <a
                className="sf-button"
                href={categoryHref("Todos")}
                onClick={(event) => onCategory(event, "Todos")}
              >
                Explorar catálogo
              </a>
              <a
                className="sf-button sf-button-outline"
                href={categoryHref("Personalizados")}
                onClick={(event) => onCategory(event, "Personalizados")}
              >
                Hazlo personal
              </a>
            </div>
            <span className="sf-hero-note">
              Hecho para regalar. Pensado para recordar.
            </span>
          </div>
        </div>
      </section>
      <div className="sf-benefits" aria-label="Detalles de nuestra tienda">
        <div className="sf-container sf-benefits-inner">
          <div>
            <Icon name="gift" size={34} />
            <span>
              <strong>Detalles con intención</strong>
              <small>Regalos que transmiten lo que sientes.</small>
            </span>
          </div>
          <div>
            <Icon name="pencil" size={34} />
            <span>
              <strong>Personalización a tu estilo</strong>
              <small>Convierte tus ideas en algo único.</small>
            </span>
          </div>
          <div>
            <Icon name="sprig" size={34} />
            <span>
              <strong>Para cada ocasión</strong>
              <small>Cumpleaños, bodas, eventos y más.</small>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
const collections = [
  {
    category: "Regalos",
    image: "gifts-hero-580.webp",
    position: "78% 50%",
    description: "Regalos envueltos con listones verde olivo",
  },
  {
    category: "Personalizados",
    image: "personalized-gifts-580.webp",
    position: "76% 45%",
    description: "Caja de madera grabada y detalles para personalizar",
  },
  {
    category: "Empresas y eventos",
    image: "corporate-gifts-580.webp",
    position: "50% 50%",
    description: "Obsequios coordinados para equipos y celebraciones",
  },
];
export function Collections({ onCategory }) {
  return (
    <section
      className="sf-collections"
      id="categorias"
      aria-labelledby="collections-title"
    >
      <div className="sf-container">
        <div className="sf-centered-heading">
          <h2 id="collections-title">Un detalle para cada historia</h2>
          <p>Encuentra una forma muy tuya de regalar.</p>
        </div>
        <div className="sf-collection-grid">
          {collections.map((item) => (
            <a
              className="sf-collection"
              key={item.category}
              href={categoryHref(item.category)}
              onClick={(event) => onCategory(event, item.category)}
            >
              <div className="sf-collection-image">
                <img
                  src={"/images/" + item.image}
                  alt={item.description}
                  width="280"
                  height="280"
                  loading="lazy"
                  decoding="async"
                  style={{ objectPosition: item.position }}
                />
              </div>
              <h3>{item.category}</h3>
              <span>
                Explorar <Icon name="arrow" size={16} />
              </span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Personalization({ onCategory, onQuote }) {
  return (
    <section
      className="sf-personal"
      id="personalizacion"
      aria-labelledby="personal-title"
    >
      <img
        className="sf-personal-photo"
        src="/images/personalized-gifts-828.webp"
        srcSet="/images/personalized-gifts-828.webp 828w, /images/personalized-gifts.webp 1586w"
        sizes="100vw"
        alt="Caja de madera grabada, taza y bolsa de tela junto a un regalo con listón."
        width="1586"
        height="992"
        loading="lazy"
        decoding="async"
      />
      <div className="sf-container sf-personal-inner">
        <div className="sf-personal-copy">
          <p className="sf-eyebrow">Muy tuyo. Muy especial.</p>
          <h2 id="personal-title">Que lleve un poquito de ti.</h2>
          <p>
            Un nombre, una fecha, una idea. Descubre los detalles que puedes
            hacer únicos.
          </p>
          <div className="sf-personal-actions">
            <a
              className="sf-button"
              href={categoryHref("Personalizados")}
              onClick={(event) => onCategory(event, "Personalizados")}
            >
              Ver personalizables
            </a>
            <button
              type="button"
              className="sf-button sf-button-outline"
              onClick={onQuote}
            >
              Cotizar mi diseño
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
export function About() {
  return (
    <section
      className="sf-about sf-container"
      id="nosotros"
      aria-labelledby="about-title"
    >
      <h2 id="about-title">De Saltillo, para tus momentos especiales.</h2>
      <p>
        Creemos en esos detalles que hacen sonreír, que acompañan una
        celebración y que se convierten en recuerdos. Regalos personales,
        detalles para tu equipo y recuerdos para compartir.
      </p>
    </section>
  );
}
export function Footer({ onCategory, onFaq, whatsappNumber = "" }) {
  const whatsappUrl = whatsappContactUrl(whatsappNumber);
  return (
    <footer className="sf-footer">
      <div className="sf-container">
        <div className="sf-footer-main">
          <div className="sf-footer-brand">
            <Wordmark footer />
            <p>Detalles que se convierten en recuerdos.</p>
          </div>
          <nav aria-label="Explora la tienda">
            <h3>Explora</h3>
            <div className="sf-footer-links">
              {["Todos", "Regalos", "Personalizados", "Empresas y eventos"].map((category) => (
                <a
                  key={category}
                  href={categoryHref(category)}
                  onClick={(event) => onCategory(event, category)}
                >
                  {category === "Todos" ? "Catálogo" : category}
                </a>
              ))}
            </div>
          </nav>
          <nav aria-label="Información para tu visita">
            <h3>Tu visita</h3>
            <button type="button" className="sf-footer-link" onClick={onFaq}>
              Preguntas frecuentes
            </button>
          </nav>
          <div>
            <h3>Nuestra tienda</h3>
            <p>Saltillo, Coahuila · México</p>
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                WhatsApp
              </a>
            )}
            <a href="mailto:contacto@suvenirssaltillo.shop">
              contacto@suvenirssaltillo.shop
            </a>
          </div>
        </div>
        <div className="sf-footer-bottom">
          <p>
            © {new Date().getFullYear()} Souvenirs Saltillo. Todos los derechos
            reservados.
          </p>
          <p>
            Disponibilidad y entrega sujetas a cantidad, personalización y
            destino.
          </p>
        </div>
      </div>
    </footer>
  );
}
