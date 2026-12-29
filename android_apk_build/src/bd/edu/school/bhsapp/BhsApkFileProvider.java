package bd.edu.school.bhsapp;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * Pure Android SDK scoped ContentProvider (zero AndroidX dependency) that grants
 * strictly read-only access to the SHA-256 verified APK update file inside
 * `<cacheDir>/updates/bhs-app-update.apk` for Android 7-15 Package Installer.
 */
public class BhsApkFileProvider extends ContentProvider {

    public static final String AUTHORITY = "bd.edu.school.bhsapp.apkprovider";
    public static final String UPDATE_DIR_NAME = "updates";
    public static final String UPDATE_FILE_NAME = "bhs-app-update.apk";
    public static final String UPDATE_URI_PATH = "/update.apk";
    public static final String APK_MIME_TYPE = "application/vnd.android.package-archive";

    public static File getUpdateDir(Context context) {
        return new File(context.getCacheDir(), UPDATE_DIR_NAME);
    }

    public static File getUpdateApkFile(Context context) {
        return new File(getUpdateDir(context), UPDATE_FILE_NAME);
    }

    public static Uri getUpdateApkUri() {
        return Uri.parse("content://" + AUTHORITY + UPDATE_URI_PATH);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolveVerifiedUpdateFile(Uri uri) throws FileNotFoundException {
        if (uri == null || !UPDATE_URI_PATH.equals(uri.getPath())) {
            throw new FileNotFoundException("Invalid APK update URI");
        }
        Context context = getContext();
        if (context == null) {
            throw new FileNotFoundException("Provider context unavailable");
        }
        File updateDir = getUpdateDir(context);
        File apkFile = getUpdateApkFile(context);
        try {
            String dirCanonical = updateDir.getCanonicalPath();
            String fileCanonical = apkFile.getCanonicalPath();
            if (!fileCanonical.startsWith(dirCanonical + File.separator)) {
                throw new SecurityException("Blocked path traversal outside APK update cache");
            }
        } catch (IOException e) {
            throw new FileNotFoundException("Could not resolve APK update file path");
        }
        if (!apkFile.exists() || !apkFile.isFile()) {
            throw new FileNotFoundException("APK update file not found");
        }
        return apkFile;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) {
            throw new SecurityException("BhsApkFileProvider is strictly read-only");
        }
        File apkFile = resolveVerifiedUpdateFile(uri);
        return ParcelFileDescriptor.open(apkFile, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(
        Uri uri,
        String[] projection,
        String selection,
        String[] selectionArgs,
        String sortOrder
    ) {
        File apkFile;
        try {
            apkFile = resolveVerifiedUpdateFile(uri);
        } catch (FileNotFoundException e) {
            return null;
        }

        String[] cols = (projection != null && projection.length > 0)
            ? projection
            : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };

        MatrixCursor cursor = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) {
                row[i] = UPDATE_FILE_NAME;
            } else if (OpenableColumns.SIZE.equals(cols[i])) {
                row[i] = apkFile.length();
            } else {
                row[i] = null;
            }
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        if (uri != null && UPDATE_URI_PATH.equals(uri.getPath())) {
            return APK_MIME_TYPE;
        }
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Read-only APK update provider");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only APK update provider");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only APK update provider");
    }
}
