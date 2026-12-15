export type AppDialogVariant = 'info' | 'success' | 'warning' | 'error' | 'danger';

export interface AppAlertOptions {
  title?: string;
  variant?: Exclude<AppDialogVariant, 'danger'>;
  confirmLabel?: string;
}

export interface AppConfirmOptions {
  title?: string;
  variant?: 'primary' | 'danger' | 'warning';
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface AppPromptOptions {
  title?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  inputType?: 'text' | 'password';
}

export type AppDialogRequest =
  | {
      id: string;
      kind: 'alert';
      message: string;
      title: string;
      variant: Exclude<AppDialogVariant, 'danger'>;
      confirmLabel: string;
      resolve: () => void;
    }
  | {
      id: string;
      kind: 'confirm';
      message: string;
      title: string;
      variant: 'primary' | 'danger' | 'warning';
      confirmLabel: string;
      cancelLabel: string;
      resolve: (confirmed: boolean) => void;
    }
  | {
      id: string;
      kind: 'prompt';
      message: string;
      title: string;
      defaultValue: string;
      placeholder: string;
      confirmLabel: string;
      cancelLabel: string;
      inputType: 'text' | 'password';
      resolve: (value: string | null) => void;
    };

type DialogHandler = (request: AppDialogRequest) => void;

let activeHandler: DialogHandler | null = null;
let requestCounter = 0;

function nextDialogId(): string {
  requestCounter += 1;
  return `app-dialog-${Date.now()}-${requestCounter}`;
}

export function registerAppDialogHandler(handler: DialogHandler | null): () => void {
  activeHandler = handler;
  return () => {
    if (activeHandler === handler) {
      activeHandler = null;
    }
  };
}

export function inferAlertVariant(message: string): Exclude<AppDialogVariant, 'danger'> {
  const text = String(message || '').trim();
  const isError =
    /ไม่สำเร็จ|ผิดพลาด|ล้มเหลว|ไม่สามารถ|ไม่อนุญาต|ไม่ถูกต้อง|ไม่พบ|ไม่มีสิทธิ์|ดูข้อมูลอย่างเดียว|เกิดข้อผิดพลาด|\bError\b|\berror\b|เกิน\s*\d+|รองรับเฉพาะ|สิ้นสุดแล้ว|ต้องดำเนินการผ่าน/i.test(
      text,
    );
  if (isError) return 'error';

  const isSuccess = /สำเร็จ|เรียบร้อย|คัดลอก|✅|🎉/.test(text);
  if (isSuccess) return 'success';

  const isWarning =
    /กรุณา|โปรด|คำเตือน|เซสชันหมดอายุ|ยังไม่ครบ|ไม่มีในแบบบ้าน|เฉพาะผู้ดูแล|มีอยู่ในระบบแล้ว|ไม่มีข้อมูล|เลือก.*ก่อน|ระบุ/.test(
      text,
    );
  if (isWarning) return 'warning';

  return 'info';
}

export function inferAlertTitle(variant: Exclude<AppDialogVariant, 'danger'>): string {
  switch (variant) {
    case 'success':
      return 'ดำเนินการสำเร็จ';
    case 'error':
      return 'เกิดข้อผิดพลาด';
    case 'warning':
      return 'แจ้งเตือน';
    default:
      return 'แจ้งให้ทราบ';
  }
}

export function inferConfirmVariant(message: string): 'primary' | 'danger' | 'warning' {
  const text = String(message || '').trim();
  if (/ลบ|ยกเลิก|ปิดการใช้งาน|ล้าง|ทิ้งการแก้ไข|แทนที่|ย้อนสถานะ|delete|cancel|remove|reset/i.test(text)) {
    return 'danger';
  }
  if (/คำเตือน|ยืนยัน/.test(text)) {
    return 'primary';
  }
  return 'primary';
}

export function appAlert(message: string, options?: AppAlertOptions): Promise<void> {
  const text = String(message ?? '');
  if (!activeHandler) {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(text);
    }
    return Promise.resolve();
  }

  const variant = options?.variant ?? inferAlertVariant(text);
  const title = options?.title ?? inferAlertTitle(variant);
  const confirmLabel = options?.confirmLabel ?? 'ตกลง';

  return new Promise<void>((resolve) => {
    activeHandler?.({
      id: nextDialogId(),
      kind: 'alert',
      message: text,
      title,
      variant,
      confirmLabel,
      resolve,
    });
  });
}

export function appConfirm(message: string, options?: AppConfirmOptions): Promise<boolean> {
  const text = String(message ?? '');
  if (!activeHandler) {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Promise.resolve(Boolean(window.confirm(text)));
    }
    return Promise.resolve(false);
  }

  const variant = options?.variant ?? inferConfirmVariant(text);
  const title =
    options?.title ?? (variant === 'danger' ? 'ยืนยันการดำเนินการ' : 'ยืนยันรายการ');
  const confirmLabel = options?.confirmLabel ?? 'ยืนยัน';
  const cancelLabel = options?.cancelLabel ?? 'ยกเลิก';

  return new Promise<boolean>((resolve) => {
    activeHandler?.({
      id: nextDialogId(),
      kind: 'confirm',
      message: text,
      title,
      variant,
      confirmLabel,
      cancelLabel,
      resolve,
    });
  });
}

export function appPrompt(
  message: string,
  defaultValueOrOptions?: string | AppPromptOptions,
): Promise<string | null> {
  const text = String(message ?? '');
  const options: AppPromptOptions =
    typeof defaultValueOrOptions === 'string'
      ? { defaultValue: defaultValueOrOptions }
      : (defaultValueOrOptions ?? {});

  if (!activeHandler) {
    if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
      return Promise.resolve(window.prompt(text, options.defaultValue));
    }
    return Promise.resolve(null);
  }

  return new Promise<string | null>((resolve) => {
    activeHandler?.({
      id: nextDialogId(),
      kind: 'prompt',
      message: text,
      title: options.title ?? 'กรอกข้อมูล',
      defaultValue: options.defaultValue ?? '',
      placeholder: options.placeholder ?? 'พิมพ์ข้อความที่นี่...',
      confirmLabel: options.confirmLabel ?? 'ยืนยัน',
      cancelLabel: options.cancelLabel ?? 'ยกเลิก',
      inputType: options.inputType ?? 'text',
      resolve,
    });
  });
}
