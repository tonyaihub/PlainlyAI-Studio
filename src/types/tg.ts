export interface CatalogProduct {
  id: number;
  slug: string;
  title: string;
  description: string;
  price_stars: number;
}

export interface CheckoutResponse {
  order_id: number;
  invoice_link: string;
}

export type InvoiceStatus = 'paid' | 'cancelled' | 'failed' | 'pending' | string;

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready?: () => void;
        expand?: () => void;
        colorScheme?: 'light' | 'dark';
        openInvoice?: (url: string, callback?: (status: InvoiceStatus) => void) => void;
        showAlert?: (message: string, callback?: () => void) => void;
        HapticFeedback?: {
          impactOccurred?: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
          notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
        };
        MainButton?: {
          text: string;
          isVisible: boolean;
          isActive: boolean;
          show: () => void;
          hide: () => void;
          enable: () => void;
          disable: () => void;
          setText: (text: string) => void;
          showProgress: (leaveActive?: boolean) => void;
          hideProgress: () => void;
          onClick: (cb: () => void) => void;
          offClick: (cb: () => void) => void;
        };
      };
    };
  }
}
