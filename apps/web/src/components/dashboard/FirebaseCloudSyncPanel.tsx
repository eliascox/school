'use client';

import React, { useState, useEffect } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Database,
  ShieldCheck,
  Server,
  Zap,
  Bell,
  KeyRound,
  LogOut,
  Lock,
  Eye,
  EyeOff
} from 'lucide-react';
import {
  firebaseSyncService,
  CloudSyncProgress,
  CloudSyncStatus,
  CloudAuthUser,
} from '@/services/firebaseSyncService';
import { studentService } from '@/services/studentService';
import { pushNotificationService } from '@/services/pushNotificationService';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';
import { useFirebaseAuth } from '@/components/auth/FirebaseAuthProvider';

export default function FirebaseCloudSyncPanel() {
  const firebaseAuth = useFirebaseAuth();
  const [status, setStatus] = useState<CloudSyncStatus>(firebaseSyncService.getStatus());
  const [cloudUser, setCloudUser] = useState<CloudAuthUser | null>(
    firebaseAuth.isAdmin && firebaseAuth.identity
      ? { uid: firebaseAuth.identity.uid, email: firebaseAuth.identity.email }
      : firebaseSyncService.getCloudAuthUser()
  );
  const [authReady, setAuthReady] = useState<boolean>(
    firebaseAuth.ready || Boolean(firebaseSyncService.getCloudAuthUser())
  );
  const [rememberedUser] = useState<CloudAuthUser | null>(() => firebaseSyncService.getRememberedCloudAuthMeta());
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<{ success: boolean; message: string } | null>(null);

  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<CloudSyncProgress | null>(null);

  const [isPulling, setIsPulling] = useState(false);
  const [pullProgress, setPullProgress] = useState<CloudSyncProgress | null>(null);

  const [localStudentCount, setLocalStudentCount] = useState<number>(0);
  const [pushSubscribing, setPushSubscribing] = useState(false);
  const [pushStatus, setPushStatus] = useState<{ active: boolean; message?: string }>({
    active: false
  });

  useEffect(() => {
    if (firebaseAuth.ready) {
      setAuthReady(true);
      setCloudUser(
        firebaseAuth.identity && firebaseAuth.identity.role !== 'unauthorized'
          ? { uid: firebaseAuth.identity.uid, email: firebaseAuth.identity.email || firebaseAuth.identity.uid }
          : null
      );
    }
  }, [firebaseAuth.ready, firebaseAuth.identity]);

  useEffect(() => {
    setLocalStudentCount(studentService.getAllStudents().length);
    setStatus(firebaseSyncService.getStatus());
    const rememberedMeta = firebaseSyncService.getRememberedCloudAuthMeta();
    if (rememberedMeta?.email) {
      setAuthEmail((prev) => prev || rememberedMeta.email || '');
    }
    const unsubAuth = firebaseSyncService.subscribeCloudSession((user, ready) => {
      setCloudUser(user ? { uid: user.uid, email: user.email || user.uid } : null);
      if (ready) setAuthReady(true);
    });
    const unsubStudents = studentService.subscribe(() => {
      setLocalStudentCount(studentService.getAllStudents().length);
    });
    if (typeof window !== 'undefined') {
      const token = pushNotificationService.getCurrentToken();
      if (token) {
        setPushStatus({ active: true, message: 'এই ডিভাইসে পুশ নোটিফিকেশন সক্রিয় আছে।' });
      }
    }
    return () => {
      unsubAuth();
      unsubStudents();
    };
  }, []);

  const handleCloudSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    const cleanEmail = authEmail.trim();
    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      const msg =
        'এটি লোকাল "admin" নয় — অনুগ্রহ করে Supabase Auth-এ নিবন্ধিত সম্পূর্ণ অ্যাডমিন ইমেইল (যেমন: yourname@gmail.com) লিখুন।';
      setAuthFeedback({ success: false, message: msg });
      showToast(msg, 'error');
      return;
    }
    setSigningIn(true);
    setAuthFeedback(null);
    setTestResult(null);
    try {
      const res = await firebaseSyncService.signInCloudAdmin(cleanEmail, authPassword);
      setAuthFeedback({ success: res.success, message: res.message });
      if (res.success) {
        setAuthPassword('');
        showToast(res.message, 'success');
        const conn = await firebaseSyncService.testConnection();
        setTestResult(conn);
        if (conn.success && studentService.getAllStudents().length === 0) {
          setIsPulling(true);
          try {
            const pullRes = await firebaseSyncService.ensureWorkspaceHydratedFromCloud({
              onProgress: (p) => setPullProgress(p),
              reason: 'settings-cloud-signin',
            });
            setLocalStudentCount(pullRes.studentCount);
            setStatus(firebaseSyncService.getStatus());
            if (pullRes.studentCount > 0) {
              showToast(pullRes.message, 'success');
            }
          } catch (pullErr: any) {
            setTestResult({
              success: false,
              message: pullErr?.message || 'ডাটা সিঙ্ক করা যায়নি।',
            });
          } finally {
            setIsPulling(false);
          }
        }
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCloudSignOut = async () => {
    await firebaseSyncService.signOutCloudAdmin();
    setAuthFeedback(null);
    setTestResult(null);
    showToast('Supabase ক্লাউড অ্যাকাউন্ট থেকে সাইন-আউট করা হয়েছে।', 'info');
  };

  const handleSubscribePush = async () => {
    setPushSubscribing(true);
    try {
      const res = await pushNotificationService.subscribeToPush('admin');
      if (res.success) {
        setPushStatus({ active: true, message: res.message });
      } else {
        showToast(res.message, 'warning');
      }
    } finally {
      setPushSubscribing(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await firebaseSyncService.testConnection();
      setTestResult(res);
      setStatus(firebaseSyncService.getStatus());
    } catch (e: any) {
      setTestResult({
        success: false,
        message: e?.message || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।'
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleUploadAll = async () => {
    if (!(await confirmDialog({
      title: 'ক্লাউডে আপলোড নিশ্চিতকরণ',
      message: `আপনি কি লোকাল ডিভাইসের সকল ডাটা (${localStudentCount} জন শিক্ষার্থী ও সেটিংস) Supabase ক্লাউড ডেটাবেজে আপলোড করতে চান?`,
      confirmLabel: 'আপলোড করুন',
    }))) {
      return;
    }

    setIsUploading(true);
    setUploadProgress({
      step: 'শুরু হচ্ছে...',
      current: 0,
      total: 100,
      percent: 0,
      status: 'syncing'
    });

    try {
      const res = await firebaseSyncService.uploadAllToCloud((p) => {
        setUploadProgress(p);
      });
      setStatus(firebaseSyncService.getStatus());
      showToast(res.message, 'success');
    } catch (err: any) {
      console.warn('[FirebaseCloudSyncPanel] Upload warning:', err);
      const errMsg = err?.message || 'ক্লাউডে ডাটা আপলোড করতে ব্যর্থ হয়েছে।';
      setTestResult({ success: false, message: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handlePullAll = async () => {
    if (!(await confirmDialog({
      title: 'ক্লাউড থেকে ডাটা ডাউনলোড',
      message: 'আপনি কি গুগল ক্লাউড থেকে সর্বশেষ ডাটা ডাউনলোড করে এই ডিভাইসে প্রতিস্থাপন করতে চান?',
      confirmLabel: 'ডাউনলোড ও প্রতিস্থাপন',
      danger: true,
    }))) {
      return;
    }

    setIsPulling(true);
    setPullProgress({
      step: 'ক্লাউড অনুসন্ধান করা হচ্ছে...',
      current: 0,
      total: 100,
      percent: 0,
      status: 'syncing'
    });

    try {
      const res = await firebaseSyncService.pullAllFromCloud(
        (p) => {
          setPullProgress(p);
        },
        { force: true, reason: 'settings-manual-pull' }
      );
      setLocalStudentCount(studentService.getAllStudents().length || res.studentCount);
      setStatus(firebaseSyncService.getStatus());
      setTestResult({ success: true, message: res.message });
      showToast(res.message, 'success');
    } catch (err: any) {
      console.warn('[FirebaseCloudSyncPanel] Pull warning:', err);
      const errMsg = err?.message || 'ক্লাউড থেকে ডাটা নামাতে ব্যর্থ হয়েছে।';
      setTestResult({ success: false, message: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setIsPulling(false);
    }
  };

  const formatDate = (isoString: string | null) => {
    if (!isoString) return 'এখনও সিঙ্ক করা হয়নি';
    try {
      return new Date(isoString).toLocaleString('bn-BD', {
        dateStyle: 'medium',
        timeStyle: 'short'
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-sky-200 dark:border-sky-900/60 p-6 sm:p-7 shadow-sm space-y-6">
      
      {/* Header with Cloud Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
            <Cloud className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                Supabase PostgreSQL ক্লাউড ডাটাবেজ
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                সক্রিয়
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              প্রজেক্ট: <strong className="font-mono text-sky-600 dark:text-sky-400">{status.projectId}</strong> • PostgreSQL + Realtime লাইভ সিঙ্ক
            </p>
          </div>
        </div>

        {/* Test Connection Button */}
        <button
          type="button"
          onClick={handleTestConnection}
          disabled={testingConnection}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition disabled:opacity-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${testingConnection ? 'animate-spin text-sky-600' : ''}`} />
          <span>{testingConnection ? 'সংযোগ পরীক্ষা হচ্ছে...' : 'সংযোগ পরীক্ষা করুন'}</span>
        </button>
      </div>

      {/* Firebase Cloud Authentication Box */}
      <div className={`p-4 rounded-2xl border ${
        cloudUser
          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/70'
          : !authReady && rememberedUser
            ? 'bg-sky-50/70 dark:bg-sky-950/25 border-sky-200 dark:border-sky-900/70'
            : 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
      }`}>
        {cloudUser ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200 truncate">
                  স্থায়ী ক্লাউড অটো-কানেক্ট সক্রিয়: {cloudUser.email || 'Admin User'}
                </p>
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                  রিয়েল-টাইম লাইভ সিঙ্ক চালু (পিসি, মোবাইল ও ওয়েবসাইট সর্বদা সিঙ্ক থাকবে) • <span className="font-mono">UID: {cloudUser.uid}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloudSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>সাইন-আউট</span>
            </button>
          </div>
        ) : !authReady ? (
          <div className="flex items-center gap-3">
            <RefreshCw className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
            <p className="text-xs font-bold text-sky-900 dark:text-sky-200">
              {rememberedUser
                ? `সংরক্ষিত ক্লাউড সেশন পুনরায় যুক্ত হচ্ছে (${rememberedUser.email || rememberedUser.uid})...`
                : 'Supabase ক্লাউড সেশন যাচাই হচ্ছে...'}
            </p>
          </div>
        ) : (
          <form onSubmit={handleCloudSignIn} autoComplete="off" className="space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  Supabase ক্লাউড সাইন-ইন (পারমিশনের জন্য প্রয়োজনীয়)
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  শিক্ষার্থী ও ক্লাউড ডাটা সিঙ্ক করতে আপনার Supabase Auth-এর অ্যাডমিন Email (লোকাল <code className="font-mono font-bold">admin</code> নয়) ও Password দিয়ে একবার সাইন-ইন করুন।
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input inputMode="email"
                id="firebase-cloud-admin-email"
                type="email"
                name="firebase_cloud_admin_email"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-form-type="other"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Supabase অ্যাডমিন Email (যেমন: school@gmail.com)"
                required
                className="sm:col-span-5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <div className="sm:col-span-4 relative">
                <input
                  id="firebase-cloud-admin-password"
                  type={showAuthPassword ? 'text' : 'password'}
                  name="firebase_cloud_admin_password"
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Supabase অ্যাডমিন Password"
                  required
                  className="w-full px-3.5 py-2.5 pr-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showAuthPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                >
                  {showAuthPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={signingIn}
                className="sm:col-span-3 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-black flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
              >
                {signingIn ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>যাচাই হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>ক্লাউড সাইন-ইন</span>
                  </>
                )}
              </button>
            </div>

            {authFeedback && !authFeedback.success && (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                {authFeedback.message}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Test Result Toast */}
      {testResult && (
        <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2.5 border animate-in fade-in ${
          testResult.success
            ? 'bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
            : 'bg-rose-50 text-rose-900 border-rose-300 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
        }`}>
          {testResult.success ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{testResult.message}</span>
        </div>
      )}

      {/* Info Tiles Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-semibold">
            <Server className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>ক্লাউড প্রজেক্ট আইডি</span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm font-mono font-black text-slate-900 dark:text-white truncate">
            {status.projectId}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-semibold">
            <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>লোকাল ডিভাইসে শিক্ষার্থী</span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            {localStudentCount} জন
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-semibold">
            <Zap className="w-4 h-4 text-amber-500" />
            <span>ইন্টারনেট স্ট্যাটাস</span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm font-bold flex items-center gap-1.5 text-slate-900 dark:text-white">
            <span className={`w-2 h-2 rounded-full ${status.isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            {status.isOnline ? 'অনলাইন (সিঙ্ক প্রস্তুত)' : 'অফলাইন'}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>সর্বশেষ ক্লাউড সিঙ্ক</span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
            {formatDate(status.lastSyncTime)}
          </p>
        </div>
      </div>

      {/* Action Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        
        {/* Card 1: Upload to Cloud */}
        <div className="p-5 rounded-2xl bg-gradient-to-b from-sky-50/50 to-white dark:from-sky-950/20 dark:to-slate-900 border border-sky-200 dark:border-sky-900 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sky-800 dark:text-sky-300 font-extrabold text-sm">
              <CloudUpload className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <span>লোকাল ডাটা ক্লাউডে আপলোড করুন</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              আপনার কম্পিউটার বা মোবাইলে থাকা শিক্ষার্থী, প্রতিষ্ঠান সেটিংস ও ক্লাস ডাটা এক ক্লিকে Supabase PostgreSQL ক্লাউডে পাঠিয়ে দিন। এরপর অন্য যেকোনো ডিভাইস থেকে এটি পাওয়া যাবে।
            </p>
          </div>

          {/* Upload Progress Bar */}
          {uploadProgress && (
            <div className="space-y-1.5 p-3 rounded-xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-sky-800 text-xs">
              <div className="flex justify-between font-bold text-slate-700 dark:text-slate-200">
                <span>{uploadProgress.step}</span>
                <span>{uploadProgress.percent}%</span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-sky-600 h-full rounded-full transition-all duration-300"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleUploadAll}
            disabled={isUploading || isPulling}
            className="w-full py-3 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-sky-600/20 transition cursor-pointer disabled:opacity-50"
          >
            {isUploading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>ক্লাউডে পাঠানো হচ্ছে...</span>
              </>
            ) : (
              <>
                <CloudUpload className="w-4 h-4" />
                <span>ক্লাউডে সম্পূর্ণ ডাটা ব্যাকআপ করুন</span>
              </>
            )}
          </button>
        </div>

        {/* Card 2: Pull from Cloud */}
        <div className="p-5 rounded-2xl bg-gradient-to-b from-indigo-50/50 to-white dark:from-indigo-950/20 dark:to-slate-900 border border-indigo-200 dark:border-indigo-900 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-indigo-800 dark:text-indigo-300 font-extrabold text-sm">
              <CloudDownload className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <span>ক্লাউড থেকে ডাটা পুনরুদ্ধার / সিঙ্ক করুন</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              নতুন ল্যাপটপ, ফোন বা অন্য কোনো ব্রাউজার খুললে Supabase PostgreSQL ক্লাউড থেকে সর্বশেষ ডাটা নামিয়ে এনে এই ডিভাইসে তাৎক্ষণিক সক্রিয় করুন।
            </p>
          </div>

          {/* Pull Progress Bar */}
          {pullProgress && (
            <div className="space-y-1.5 p-3 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 text-xs">
              <div className="flex justify-between font-bold text-slate-700 dark:text-slate-200">
                <span>{pullProgress.step}</span>
                <span>{pullProgress.percent}%</span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-indigo-600 h-full rounded-full transition-all duration-300"
                  style={{ width: `${pullProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handlePullAll}
            disabled={isUploading || isPulling}
            className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 transition cursor-pointer disabled:opacity-50"
          >
            {isPulling ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>ক্লাউড থেকে নামানো হচ্ছে...</span>
              </>
            ) : (
              <>
                <CloudDownload className="w-4 h-4" />
                <span>ক্লাউড থেকে ডাটা সিঙ্ক করুন</span>
              </>
            )}
          </button>
        </div>

      </div>

      {/* Web Push Notification Card */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-transparent border border-amber-200/80 dark:border-amber-900/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
            <Bell className="w-5 h-5 animate-bounce" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                Web Push নোটিফিকেশন (FCM VAPID Certificate সক্রিয়)
              </h4>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                ক্লাউড ব্রডকাস্ট
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 mt-0.5 max-w-xl">
              জরুরি নোটিশ, পরীক্ষার ফলাফল প্রকাশ ও হাজিরা সতর্কবার্তা শিক্ষক ও অভিভাবকদের মোবাইল ফোনে লাইভ পৌঁছে দিতে এই ডিভাইসে নোটিফিকেশন চালু করুন।
            </p>
            {pushStatus.active && (
              <p className="text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{pushStatus.message || 'এই ডিভাইসে নোটিফিকেশন চালু রয়েছে'}</span>
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSubscribePush}
          disabled={pushSubscribing}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 active:scale-[0.98] text-white font-extrabold text-xs shadow-md shadow-amber-500/20 transition flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {pushSubscribing ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>অনুমোদন যাচাই হচ্ছে...</span>
            </>
          ) : (
            <>
              <Bell className="w-3.5 h-3.5" />
              <span>{pushStatus.active ? 'পুনরায় সক্রিয় করুন' : 'ডিভাইসে নোটিফিকেশন চালু করুন'}</span>
            </>
          )}
        </button>
      </div>

    </div>
  );
}
