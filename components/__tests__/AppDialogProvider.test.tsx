import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import AppDialogProvider from '@/components/ui/AppDialogProvider';
import {
  appAlert,
  appConfirm,
  appPrompt,
  inferAlertVariant,
  inferConfirmVariant,
} from '@/lib/ui/appDialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AppDialogProvider & appDialog helpers', () => {
  it('classifies Thai alert and confirm variants accurately', () => {
    expect(inferAlertVariant('บันทึกข้อมูลเรียบร้อยแล้ว')).toBe('success');
    expect(inferAlertVariant('บันทึกข้อมูลไม่สำเร็จ: timeout')).toBe('error');
    expect(inferAlertVariant('กรุณากรอกชื่อลูกค้า')).toBe('warning');
    expect(inferAlertVariant('รายละเอียดเพิ่มเติม')).toBe('info');

    expect(inferConfirmVariant('ต้องการลบข้อมูลนี้หรือไม่?')).toBe('danger');
    expect(inferConfirmVariant('ยืนยันการเช็คอินเข้าชมโครงการ?')).toBe('primary');
  });

  it('renders a styled alert modal and resolves when confirmed', async () => {
    const windowAlertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    render(
      <AppDialogProvider>
        <div>App Root</div>
      </AppDialogProvider>,
    );

    let resolved = false;
    let promise!: Promise<void>;
    act(() => {
      promise = appAlert('บันทึกข้อมูลลูกค้าสำเร็จ').then(() => {
        resolved = true;
      });
    });

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('ดำเนินการสำเร็จ')).toBeTruthy();
    expect(screen.getByText('บันทึกข้อมูลลูกค้าสำเร็จ')).toBeTruthy();
    expect(windowAlertSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
    await promise;
    expect(resolved).toBe(true);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('renders a styled confirm modal and resolves true/false cleanly', async () => {
    const windowConfirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      <AppDialogProvider>
        <div>App Root</div>
      </AppDialogProvider>,
    );

    let cancelPromise!: Promise<boolean>;
    act(() => {
      cancelPromise = appConfirm('ยืนยันลบเอกสารนี้?');
    });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(await cancelPromise).toBe(false);

    let confirmPromise!: Promise<boolean>;
    act(() => {
      confirmPromise = appConfirm('ยืนยันเช็คอิน?');
    });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    expect(await confirmPromise).toBe(true);

    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('renders a styled prompt modal with default value and returns user input or null on cancel', async () => {
    const windowPromptSpy = vi.spyOn(window, 'prompt').mockReturnValue('ignored');

    render(
      <AppDialogProvider>
        <div>App Root</div>
      </AppDialogProvider>,
    );

    let submitPromise!: Promise<string | null>;
    act(() => {
      submitPromise = appPrompt('ระบุชื่อผู้ใช้งานใหม่:', {
        title: 'เปลี่ยนชื่อ ID',
        defaultValue: 'old_user',
      });
    });

    expect(await screen.findByRole('dialog')).toBeTruthy();
    const input = screen.getByDisplayValue('old_user');
    fireEvent.change(input, { target: { value: 'new_user' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    expect(await submitPromise).toBe('new_user');

    let cancelPromise!: Promise<string | null>;
    act(() => {
      cancelPromise = appPrompt('ตั้งรหัส PIN:');
    });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(await cancelPromise).toBeNull();

    expect(windowPromptSpy).not.toHaveBeenCalled();
  });

  it('queues consecutive dialogs sequentially without losing any', async () => {
    render(
      <AppDialogProvider>
        <div>App Root</div>
      </AppDialogProvider>,
    );

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = appAlert('ข้อความที่ 1');
      p2 = appAlert('ข้อความที่ 2');
    });

    expect(await screen.findByText('ข้อความที่ 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
    await p1;

    expect(await screen.findByText('ข้อความที่ 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
    await p2;

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
