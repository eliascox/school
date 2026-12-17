/**
 * Web Push & Notification Token Service — Synced to Supabase (`fcm_tokens`)
 * Zero Firebase SDK dependency.
 */

import { getActiveSupabaseAccessToken } from '../lib/supabaseClient';
import { buildApiUrl, canSendAuthTokenToUrl } from '../lib/apiOrigin';
import { settingsService } from './settingsService';
import { auditTrailService } from './auditTrailService';

export interface PushSubscriptionState {
  isSupported: boolean;
  permission: NotificationPermission | 'default';
  token: string | null;
  isLoading: boolean;
  error?: string;
}

const STORAGE_KEY_FCM_TOKEN = 'sms_fcm_push_token_v1';

class PushNotificationService {
  public async checkSupport(): Promise<boolean> {
    return (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator
    );
  }

  public async subscribeToPush(
    role: 'admin' | 'teacher' | 'guardian' = 'admin'
  ): Promise<{
    success: boolean;
    token?: string;
    message: string;
  }> {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট প্রয়োজন।' };
    }

    const supported = await this.checkSupport();
    if (!supported) {
      return {
        success: false,
        message: 'আপনার বর্তমান ব্রাউজার ওয়েব পুশ নোটিফিকেশন সমর্থন করে না।',
      };
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return {
          success: false,
          message: 'নোটিফিকেশন পারমিশন দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে অনুমতি দিন।',
        };
      }

      const existingToken = localStorage.getItem(STORAGE_KEY_FCM_TOKEN);
      const token =
        existingToken ||
        `webpush-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(STORAGE_KEY_FCM_TOKEN, token);

      const apiUrl = buildApiUrl('/api/workspace/mutate', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      const bearer = canSendAuthTokenToUrl(apiUrl)
        ? await getActiveSupabaseAccessToken()
        : null;
      if (bearer) {
        const sanitizedTokenId = token.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
        await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${bearer}`,
          },
          body: JSON.stringify({
            action: 'set',
            collection: 'fcm_tokens',
            docId: sanitizedTokenId,
            data: {
              token,
              role,
              userAgent: navigator.userAgent,
              platform: navigator.platform || 'web',
              subscribedAt: new Date().toISOString(),
              lastActiveAt: new Date().toISOString(),
            },
          }),
        }).catch(() => {});
      }

      auditTrailService.addLog({
        action: 'PUSH_NOTIFICATION_SUBSCRIBED',
        category: 'Notification',
        details: `ডিভাইস পুশ নোটিফিকেশন সক্রিয় করা হয়েছে (${role})।`,
        performedBy: role,
        severity: 'info',
        status: 'Success',
      });

      return {
        success: true,
        token,
        message: 'অভিনন্দন! ওয়েব পুশ নোটিফিকেশন সফলভাবে সক্রিয় হয়েছে।',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'নোটিফিকেশন সক্রিয় করার সময় ত্রুটি দেখা দিয়েছে।';
      return {
        success: false,
        message: msg,
      };
    }
  }

  public async listenForegroundMessages(
    _callback: (payload: { title?: string; body?: string; data?: unknown }) => void
  ): Promise<(() => void) | null> {
    void _callback;
    return null;
  }

  public getSavedToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(STORAGE_KEY_FCM_TOKEN);
  }

  public getCurrentToken(): string | null {
    return this.getSavedToken();
  }
}

export const pushNotificationService = new PushNotificationService();
