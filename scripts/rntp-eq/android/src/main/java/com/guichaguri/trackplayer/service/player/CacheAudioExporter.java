
package com.guichaguri.trackplayer.service.player;

import android.net.Uri;

import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSourceInputStream;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.ContentMetadata;

import com.facebook.react.bridge.Promise;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

@UnstableApi
final class CacheAudioExporter {
    private static final Executor WORKER = Executors.newSingleThreadExecutor();

    private CacheAudioExporter() {}

    static void export(Cache cache, String url, String directory, Promise promise) {
        if (cache == null) {
            promise.resolve(null);
            return;
        }
        WORKER.execute(() -> {
            try {
                promise.resolve(copyCompleteFile(cache, url, directory));
            } catch (IOException | RuntimeException error) {
                promise.reject("CACHE_AUDIO_EXPORT_FAILED", error);
            }
        });
    }

    static String copyCompleteFile(Cache cache, String url, String directory) throws IOException {
        long length = ContentMetadata.getContentLength(cache.getContentMetadata(url));
        if (length <= 0 || !cache.isCached(url, 0, length)) return null;

        File parent = new File(directory);
        if (!parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory()) {
            throw new IOException("Download directory is unavailable");
        }
        File partial = File.createTempFile(".lx-cache-", ".part", parent);
        boolean complete = false;
        try {
            CacheDataSource dataSource = new CacheDataSource.Factory()
                    .setCache(cache)
                    .setCacheWriteDataSinkFactory(null)
                    .createDataSource();
            DataSpec request = new DataSpec.Builder()
                    .setUri(Uri.parse(url))
                    .setKey(url)
                    .setLength(length)
                    .build();
            try (DataSourceInputStream input = new DataSourceInputStream(dataSource, request);
                 FileOutputStream output = new FileOutputStream(partial)) {
                byte[] buffer = new byte[64 * 1024];
                long remaining = length;
                while (remaining > 0) {
                    int read = input.read(buffer, 0, (int) Math.min(remaining, buffer.length));
                    if (read < 0) throw new IOException("Playback cache is missing audio bytes");
                    output.write(buffer, 0, read);
                    remaining -= read;
                }
            }
            complete = true;
            return partial.getAbsolutePath();
        } finally {
            if (!complete) partial.delete();
        }
    }
}
