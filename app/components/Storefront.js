"use client";
import { useEffect, useRef, useState } from "react";
import {
  readStoreFilters,
  selectStoreProducts,
  categoryHref,
  canSortByPrice,
} from "../../packages/core/storefront.mjs";
import {
  CART_STORAGE_KEY,
  parseCart,
  serializeCart,
  addToCart as addLine,
  setCartQuantity,
  removeFromCart,
  cartItemCount,
} from "../../packages/core/cart.mjs";
import Header from "./storefront/Header";
import {
  Hero,
  Collections,
  Personalization,
  About,
  Footer,
} from "./storefront/Sections";
import Catalog from "./storefront/Catalog";
import Cart from "./storefront/Cart";
import { ProductDialog, FaqDialog } from "./storefront/Dialogs";
import QuoteAssistant from "./storefront/QuoteAssistant";
import Icon from "./storefront/Icons";

export default function Storefront({
  products: initialProducts,
  total: initialTotal = initialProducts.length,
  unavailable,
  whatsappNumber = "",
  initialFilters = readStoreFilters(),
}) {
  const [category, setCategory] = useState(initialFilters.category);
  const [subcategory, setSubcategory] = useState(
    initialFilters.subcategory || "",
  );
  const [query, setQuery] = useState(initialFilters.query);
  const [sort, setSort] = useState(initialFilters.sort);
  const [product, setProduct] = useState(null),
    [faq, setFaq] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteContext, setQuoteContext] = useState(null);
  // El carrito vive en localStorage y solo guarda id + cantidad; los precios
  // se resuelven en el servidor al pagar.
  const [cart, setCart] = useState([]),
    [cartLoaded, setCartLoaded] = useState(false),
    [cartOpen, setCartOpen] = useState(false);
  useEffect(() => {
    try {
      setCart(parseCart(window.localStorage.getItem(CART_STORAGE_KEY)));
    } catch {
      setCart([]);
    }
    setCartLoaded(true);
  }, []);
  useEffect(() => {
    if (!cartLoaded) return;
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, serializeCart(cart));
    } catch {
      // Sin almacenamiento, el carrito solo vive en esta visita.
    }
  }, [cart, cartLoaded]);
  function addToCart(product, qty = product?.minQuantity || 1) {
    if (
      typeof product?.publicPrice !== "number" ||
      !Number.isFinite(product.publicPrice) ||
      product.publicPrice <= 0 ||
      product.currency !== "MXN"
    )
      return;
    try {
      setCart((current) => addLine(current, product.id, qty));
      setCartOpen(true);
    } catch {
      // Cantidad fuera de rango o carrito lleno: no se agrega nada.
    }
  }
  function openQuote(context = { category, subcategory }) {
    setQuoteContext(context);
    setQuoteOpen(true);
  }
  useEffect(() => {
    const openFromHash = () => {
      if (
        window.location.hash === "#personaliza" ||
        window.location.hash === "#cotizar"
      ) {
        const filters = readStoreFilters(new URLSearchParams(window.location.search));
        setQuoteContext({ category: filters.category, subcategory: filters.subcategory });
        setQuoteOpen(true);
      }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);
  function closeQuote() {
    setQuoteOpen(false);
    if (["#personaliza", "#cotizar"].includes(window.location.hash))
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
  }
  const searchRef = useRef(null);
  const [items, setItems] = useState(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [cartProducts, setCartProducts] = useState([]);
  const validSort =
    sort.startsWith("price-") && !canSortByPrice(items) ? "recent" : sort;
  const filtered = items;
  const firstFilters = useRef(true);
  useEffect(() => {
    if (firstFilters.current) {
      firstFilters.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: "48", offset: "0" });
        if (category !== "Todos") params.set("categoria", category);
        if (subcategory) params.set("subcategoria", subcategory);
        if (query) params.set("q", query);
        if (validSort !== "recent") params.set("orden", validSort);
        const response = await fetch(`/api/products?${params}`, {
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "catalog");
        setItems(result.products);
        setTotal(result.total);
      } catch (error) {
        if (error.name !== "AbortError") {
          setItems([]);
          setTotal(0);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [category, subcategory, query, validSort]);
  async function loadMore() {
    if (loading || items.length >= total) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        limit: "48",
        offset: String(items.length),
      });
      if (category !== "Todos") params.set("categoria", category);
      if (subcategory) params.set("subcategoria", subcategory);
      if (query) params.set("q", query);
      if (validSort !== "recent") params.set("orden", validSort);
      const response = await fetch(`/api/products?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "catalog");
      setItems((current) => [...current, ...result.products]);
      setTotal(result.total);
    } catch {
      // Se conserva lo ya cargado; el botón permite reintentar.
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const known = new Set([...items, ...cartProducts].map((item) => item.id));
    const missing = cart.map((line) => line.id).filter((id) => !known.has(id));
    if (!missing.length) return;
    fetch(`/api/products?ids=${missing.map(encodeURIComponent).join(",")}`)
      .then((response) => response.json())
      .then((result) => {
        if (Array.isArray(result.products))
          setCartProducts((current) => [...current, ...result.products]);
      })
      .catch(() => {});
  }, [cart, items, cartProducts]);
  useEffect(() => {
    const url = new URL(window.location.href);
    category === "Todos"
      ? url.searchParams.delete("categoria")
      : url.searchParams.set("categoria", category);
    subcategory
      ? url.searchParams.set("subcategoria", subcategory)
      : url.searchParams.delete("subcategoria");
    query ? url.searchParams.set("q", query) : url.searchParams.delete("q");
    validSort === "recent"
      ? url.searchParams.delete("orden")
      : url.searchParams.set("orden", validSort);
    window.history.replaceState(null, "", url);
  }, [category, subcategory, query, validSort]);
  useEffect(() => {
    function restore() {
      const state = readStoreFilters(
        new URLSearchParams(window.location.search),
      );
      setCategory(state.category);
      setSubcategory(state.subcategory);
      setQuery(state.query);
      setSort(state.sort);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function navigateCategory(event, nextCategory) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    setCategory(nextCategory);
    setSubcategory("");
    setQuery("");
    setSort("recent");
    window.history.pushState(null, "", categoryHref(nextCategory));
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "auto" });
    document.getElementById("catalog-title")?.focus({ preventScroll: true });
  }
  function reset() {
    setCategory("Todos");
    setSubcategory("");
    setQuery("");
    setSort("recent");
  }
  return (
    <div className="storefront">
      <Header
        onQuote={() => openQuote()}
        onCategory={navigateCategory}
        cartCount={cartItemCount(cart)}
        onCart={() => setCartOpen(true)}
        onSearch={() => {
          document
            .getElementById("catalogo")
            ?.scrollIntoView({ behavior: "auto" });
          searchRef.current?.focus({ preventScroll: true });
        }}
      />
      <main id="contenido" tabIndex={-1}>
        <Hero onCategory={navigateCategory} />
        <Collections onCategory={navigateCategory} />
        <Catalog
          products={items}
          filtered={filtered}
          total={total}
          loading={loading}
          onLoadMore={loadMore}
          unavailable={unavailable}
          whatsappNumber={whatsappNumber}
          onQuote={() => openQuote()}
          category={category}
          subcategory={subcategory}
          query={query}
          sort={validSort}
          onCategory={(value) => {
            setCategory(value);
            setSubcategory("");
          }}
          onSubcategory={setSubcategory}
          onQuery={setQuery}
          onSort={setSort}
          onReset={reset}
          onProduct={setProduct}
          onAddToCart={addToCart}
          searchRef={searchRef}
        />
        <Personalization
          onCategory={navigateCategory}
          onQuote={() => openQuote()}
        />
        <About />
      </main>
      <Footer
        onCategory={navigateCategory}
        onFaq={() => setFaq(true)}
        whatsappNumber={whatsappNumber}
      />
      <button
        type="button"
        className="sf-quote-launcher"
        onClick={() => openQuote()}
        aria-haspopup="dialog"
        aria-label="Cotiza tu idea"
      >
        <Icon name="chat" size={24} className="sf-quote-launcher-icon" />
        <span className="sf-quote-launcher-text">Cotiza tu idea</span>
      </button>
      <QuoteAssistant
        open={quoteOpen}
        onClose={closeQuote}
        products={items}
        context={quoteContext}
        onCategory={navigateCategory}
      />
      {product && (
        <ProductDialog
          key={product.id}
          product={product}
          onClose={() => setProduct(null)}
          onAddToCart={(qty) => {
            setProduct(null);
            addToCart(product, qty);
          }}
          onQuote={() => {
            setProduct(null);
            openQuote({
              category: product.category,
              subcategory: product.subcategory,
              productTitle: product.title,
            });
          }}
        />
      )}
      {faq && <FaqDialog onClose={() => setFaq(false)} />}
      <Cart
        open={cartOpen}
        cart={cart}
        products={[...items, ...cartProducts]}
        onClose={() => setCartOpen(false)}
        onSetQuantity={(id, qty) => {
          try {
            setCart((current) => setCartQuantity(current, id, qty));
          } catch {
            // Cantidad fuera de rango: no se cambia nada.
          }
        }}
        onRemove={(id) => setCart((current) => removeFromCart(current, id))}
      />
    </div>
  );
}
