/*
 * Copyright 2025 Suvink
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import JSZip from 'jszip';
import { Upload, Download, X, Loader2, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import { backgroundRemovalService } from '../services/backgroundRemovalService';

type ItemStatus = 'pending' | 'processing' | 'done' | 'error';

interface BatchItem {
    id: string;
    file: File;
    previewUrl: string;
    status: ItemStatus;
    resultUrl?: string;
    resultBlob?: Blob;
}

const outputName = (originalName: string) => {
    const dot = originalName.lastIndexOf('.');
    const base = dot > 0 ? originalName.slice(0, dot) : originalName;
    return `${base}-cutout.png`;
};

export const BatchProcessor: React.FC = () => {
    const [items, setItems] = useState<BatchItem[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const [isZipping, setIsZipping] = useState(false);
    const itemsRef = useRef<BatchItem[]>([]);
    itemsRef.current = items;

    const onDrop = useCallback((acceptedFiles: File[]) => {
        const newItems: BatchItem[] = acceptedFiles.map((file) => ({
            id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
            file,
            previewUrl: URL.createObjectURL(file),
            status: 'pending'
        }));
        setItems((prev) => [...prev, ...newItems]);
    }, []);

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDrop,
        accept: {
            'image/*': ['.jpeg', '.jpg', '.png', '.webp']
        },
        multiple: true
    });

    // Process pending items sequentially, one at a time.
    useEffect(() => {
        if (isRunning) return;
        const hasPending = items.some((item) => item.status === 'pending');
        if (!hasPending) return;

        setIsRunning(true);

        const run = async () => {
            while (true) {
                const next = itemsRef.current.find((item) => item.status === 'pending');
                if (!next) break;

                setItems((prev) => prev.map((item) => (
                    item.id === next.id ? { ...item, status: 'processing' } : item
                )));

                try {
                    const blob = await backgroundRemovalService.removeBackground(next.file);
                    const resultUrl = URL.createObjectURL(blob);
                    setItems((prev) => prev.map((item) => (
                        item.id === next.id ? { ...item, status: 'done', resultUrl, resultBlob: blob } : item
                    )));
                } catch (err) {
                    console.error('Background removal failed for', next.file.name, err);
                    setItems((prev) => prev.map((item) => (
                        item.id === next.id ? { ...item, status: 'error' } : item
                    )));
                }
            }
            setIsRunning(false);
        };

        run();
    }, [items, isRunning]);

    const doneItems = items.filter((item) => item.status === 'done');
    const totalCount = items.length;
    const completedCount = items.filter((item) => item.status === 'done' || item.status === 'error').length;

    const removeItem = (id: string) => {
        setItems((prev) => prev.filter((item) => item.id !== id));
    };

    const reset = () => {
        setItems([]);
    };

    const downloadAll = async () => {
        if (doneItems.length === 0) return;
        setIsZipping(true);
        try {
            const zip = new JSZip();
            const usedNames = new Set<string>();

            for (const item of doneItems) {
                if (!item.resultBlob) continue;
                let name = outputName(item.file.name);
                while (usedNames.has(name)) {
                    name = `${item.id.slice(0, 6)}-${name}`;
                }
                usedNames.add(name);
                zip.file(name, item.resultBlob);
            }

            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(zipBlob);
            const link = document.createElement('a');
            link.download = 'cut-it-out-batch.zip';
            link.href = url;
            link.click();
            URL.revokeObjectURL(url);
        } finally {
            setIsZipping(false);
        }
    };

    const downloadOne = (item: BatchItem) => {
        if (!item.resultUrl) return;
        const link = document.createElement('a');
        link.download = outputName(item.file.name);
        link.href = item.resultUrl;
        link.click();
    };

    if (items.length === 0) {
        return (
            <div
                {...getRootProps()}
                className={clsx(
                    "border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all duration-200 ease-in-out",
                    isDragActive
                        ? "border-lime-500 bg-lime-500/10 scale-[1.02]"
                        : "border-zinc-800 hover:border-lime-500/50 hover:bg-zinc-900 bg-zinc-900/50"
                )}
            >
                <input {...getInputProps()} />
                <div className="flex flex-col items-center gap-4">
                    <div className={clsx(
                        "w-16 h-16 rounded-full flex items-center justify-center transition-colors",
                        isDragActive ? "bg-lime-500/20 text-lime-400" : "bg-zinc-800 text-zinc-500"
                    )}>
                        <Upload className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                        <p className="text-lg font-medium text-zinc-200">
                            {isDragActive ? "Drop images here" : "Click or drag multiple images to upload"}
                        </p>
                        <p className="text-sm text-zinc-500">
                            Backgrounds are removed automatically, then bundled into one ZIP
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-6xl mx-auto space-y-6">
            <div className="flex items-center justify-between bg-zinc-900 p-4 rounded-xl border border-zinc-800">
                <div>
                    <p className="font-medium text-zinc-200">
                        {isRunning ? `Processing ${completedCount}/${totalCount}...` : `${completedCount}/${totalCount} processed`}
                    </p>
                    <p className="text-sm text-zinc-500">{doneItems.length} ready to download</p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        onClick={reset}
                        className="flex items-center gap-2 px-4 py-2 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors text-sm font-medium"
                    >
                        <RotateCcw className="w-4 h-4" />
                        Start Over
                    </button>
                    <button
                        onClick={downloadAll}
                        disabled={doneItems.length === 0 || isZipping}
                        className="flex items-center gap-2 px-6 py-2.5 bg-lime-500 hover:bg-lime-400 disabled:opacity-40 disabled:cursor-not-allowed text-black rounded-lg font-bold transition-all shadow-lg shadow-lime-500/20 active:scale-95"
                    >
                        {isZipping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                        Download All ({doneItems.length}) as ZIP
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {items.map((item) => (
                    <div key={item.id} className="relative rounded-xl overflow-hidden border border-zinc-800 bg-zinc-900 group">
                        <div
                            className="aspect-square relative"
                            style={{
                                backgroundImage: `
                                    linear-gradient(45deg, #18181b 25%, transparent 25%),
                                    linear-gradient(-45deg, #18181b 25%, transparent 25%),
                                    linear-gradient(45deg, transparent 75%, #18181b 75%),
                                    linear-gradient(-45deg, transparent 75%, #18181b 75%)
                                `,
                                backgroundSize: '16px 16px',
                                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px'
                            }}
                        >
                            <img
                                src={item.resultUrl ?? item.previewUrl}
                                alt={item.file.name}
                                className="w-full h-full object-contain"
                            />

                            {item.status === 'processing' && (
                                <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/70">
                                    <Loader2 className="w-6 h-6 text-lime-500 animate-spin" />
                                </div>
                            )}

                            {item.status === 'done' && (
                                <div className="absolute top-2 right-2 bg-zinc-950/80 rounded-full p-1">
                                    <CheckCircle2 className="w-4 h-4 text-lime-400" />
                                </div>
                            )}

                            {item.status === 'error' && (
                                <div className="absolute inset-0 flex items-center justify-center bg-red-950/40">
                                    <AlertCircle className="w-6 h-6 text-red-400" />
                                </div>
                            )}

                            <button
                                onClick={() => removeItem(item.id)}
                                className="absolute top-2 left-2 bg-zinc-950/80 rounded-full p-1 text-zinc-400 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                                title="Remove"
                            >
                                <X className="w-4 h-4" />
                            </button>

                            {item.status === 'done' && (
                                <button
                                    onClick={() => downloadOne(item)}
                                    className="absolute bottom-2 right-2 bg-zinc-950/80 rounded-full p-1.5 text-zinc-300 hover:text-lime-400 opacity-0 group-hover:opacity-100 transition-opacity"
                                    title="Download this image"
                                >
                                    <Download className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                        <p className="px-2 py-1.5 text-xs text-zinc-500 truncate" title={item.file.name}>
                            {item.file.name}
                        </p>
                    </div>
                ))}
            </div>
        </div>
    );
};
