import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { CatalogProduct, CheckoutResponse, InvoiceStatus } from '../types/tg';

interface CatalogViewProps {
  apiBaseUrl: string; // Например: "https://plainlyai-studio-api.<subдомен>.workers.dev"
  onOrderPaid?: (orderId: number, product: CatalogProduct) => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({ apiBaseUrl, onOrderPaid }) => {
  const [items, setItems] = useState<CatalogProduct[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const webApp = window.Telegram?.WebApp;
  const initData = webApp?.initData ?? '';

  const selectedProduct = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
    );
  }, [items, query]);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`${apiBaseUrl}/api/v1/catalog`, {
        headers: {
          Authorization: `tma ${initData}`,
        },
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Catalog request failed (${res.status})`);
      }

      const data = (await res.json()) as { items?: CatalogProduct[] };
      const list = data.items ?? [];
      setItems(list);
      if (list.length > 0) {
        setSelectedId((prev) => prev ?? list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load catalog');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, initData]);

  useEffect(() => {
    webApp?.ready?.();
    webApp?.expand?.();
    void fetchCatalog();
  }, [fetchCatalog, webApp]);

  const handleCheckout = useCallback(async () => {
    if (!selectedProduct || paying) return;

    if (!initData) {
      setError('Open this Mini App inside Telegram to pay with Stars.');
      return;
    }

    setPaying(true);
    setError(null);
    setBanner(null);
    webApp?.HapticFeedback?.impactOccurred?.('medium');
    webApp?.MainButton?.showProgress?.(true);

    try {
      const res = await fetch(`${apiBaseUrl}/api/v1/orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `tma ${initData}`,
        },
        body: JSON.stringify({ productId: selectedProduct.id }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Checkout failed (${res.status})`);
      }

      const checkout = (await res.json()) as CheckoutResponse;

      if (!webApp?.openInvoice) {
        throw new Error('Telegram invoice sheet is unavailable in this client.');
      }

      webApp.openInvoice(checkout.invoice_link, (status: InvoiceStatus) => {
        webApp?.MainButton?.hideProgress?.();
        setPaying(false);

        if (status === 'paid') {
          webApp?.HapticFeedback?.notificationOccurred?.('success');
          setBanner(
            `Order #${checkout.order_id} paid. Check your chat with the bot for instant delivery.`
          );
          onOrderPaid?.(checkout.order_id, selectedProduct);
        } else if (status === 'cancelled') {
          webApp?.HapticFeedback?.notificationOccurred?.('warning');
          setBanner('Payment cancelled.');
        } else if (status === 'pending') {
          setBanner('Payment is pending confirmation.');
        } else {
          webApp?.HapticFeedback?.notificationOccurred?.('error');
          setError(`Payment status: ${status}`);
        }
      });
    } catch (err) {
      webApp?.MainButton?.hideProgress?.();
      webApp?.HapticFeedback?.notificationOccurred?.('error');
      setError(err instanceof Error ? err.message : 'Unable to create invoice');
      setPaying(false);
    }
  }, [apiBaseUrl, initData, onOrderPaid, paying, selectedProduct, webApp]);

  // Привязка нативной MainButton к выбранному товару
  useEffect(() => {
    const mainBtn = webApp?.MainButton;
    if (!mainBtn) return;

    if (!selectedProduct || loading) {
      mainBtn.hide();
      return;
    }

    const label =
      selectedProduct.price_stars > 0
        ? `Buy "${selectedProduct.title}" • ${selectedProduct.price_stars} ★`
        : `Get "${selectedProduct.title}" • Free`;

    mainBtn.setText(label.slice(0, 64));
    mainBtn.enable();
    mainBtn.show();

    const onClick = () => {
      void handleCheckout();
    };

    mainBtn.onClick(onClick);
    return () => {
      mainBtn.offClick(onClick);
    };
  }, [handleCheckout, loading, selectedProduct, webApp]);

  return (
    <section
      style={{
        minHeight: '100vh',
        padding: '16px 16px 88px',
        backgroundColor: 'var(--tg-theme-bg-color, #ffffff)',
        color: 'var(--tg-theme-text-color, #111827)',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <header style={{ marginBottom: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>PlainlyAI Studio</h1>
        <p
          style={{
            margin: '4px 0 12px',
            fontSize: 13,
            color: 'var(--tg-theme-hint-color, #6b7280)',
          }}
        >
          Curated AI prompt packs &amp; workflows • Instant chat delivery
        </p>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search packs, prompts, workflows..."
          aria-label="Search catalog"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: 12,
            border: '1px solid var(--tg-theme-section-separator-color, #e5e7eb)',
            backgroundColor: 'var(--tg-theme-secondary-bg-color, #f3f4f6)',
            color: 'var(--tg-theme-text-color, #111827)',
            fontSize: 14,
            outline: 'none',
          }}
        />
      </header>

      {banner && (
        <div
          role="status"
          style={{
            padding: 12,
            borderRadius: 12,
            marginBottom: 12,
            fontSize: 13,
            backgroundColor: 'var(--tg-theme-secondary-bg-color, #eef6ff)',
            color: 'var(--tg-theme-text-color, #0f172a)',
            borderLeft: '3px solid var(--tg-theme-button-color, #2481cc)',
          }}
        >
          {banner}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            padding: 12,
            borderRadius: 12,
            marginBottom: 12,
            fontSize: 13,
            backgroundColor: 'rgba(220, 38, 38, 0.12)',
            color: 'var(--tg-theme-destructive-text-color, #dc2626)',
          }}
        >
          <div>{error}</div>
          <button
            type="button"
            onClick={() => void fetchCatalog()}
            style={{
              marginTop: 8,
              padding: '6px 10px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              backgroundColor: 'var(--tg-theme-button-color, #2481cc)',
              color: 'var(--tg-theme-button-text-color, #ffffff)',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'grid', gap: 10 }}>
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              style={{
                height: 84,
                borderRadius: 14,
                backgroundColor: 'var(--tg-theme-secondary-bg-color, #f3f4f6)',
                opacity: 0.7,
              }}
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <p style={{ color: 'var(--tg-theme-hint-color, #6b7280)', fontSize: 14 }}>
          No packs match your search.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {filteredItems.map((item) => {
            const isSelected = item.id === selectedId;
            return (
              <article
                key={item.id}
                onClick={() => {
                  setSelectedId(item.id);
                  webApp?.HapticFeedback?.impactOccurred?.('light');
                }}
                style={{
                  padding: 14,
                  borderRadius: 14,
                  cursor: 'pointer',
                  backgroundColor: 'var(--tg-theme-secondary-bg-color, #f3f4f6)',
                  border: isSelected
                    ? '2px solid var(--tg-theme-button-color, #2481cc)'
                    : '1px solid transparent',
                  transition: 'border-color 120ms ease',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{item.title}</h2>
                  <span
                    style={{
                      flexShrink: 0,
                      padding: '4px 8px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      backgroundColor: 'var(--tg-theme-button-color, #2481cc)',
                      color: 'var(--tg-theme-button-text-color, #ffffff)',
                    }}
                  >
                    {item.price_stars > 0 ? `${item.price_stars} ★` : 'Free'}
                  </span>
                </div>

                <p
                  style={{
                    margin: '6px 0 0',
                    fontSize: 13,
                    lineHeight: 1.45,
                    color: 'var(--tg-theme-subtitle-text-color, var(--tg-theme-hint-color, #4b5563))',
                  }}
                >
                  {item.description}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
