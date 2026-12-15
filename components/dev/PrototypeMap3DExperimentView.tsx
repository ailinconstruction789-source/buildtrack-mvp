'use client';

import React from 'react';
import { LivingSiteSimulation } from '@/components/livingSite/LivingSiteSimulation';

export default function PrototypeMap3DExperimentView() {
  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 sm:p-6 space-y-4">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-black tracking-tight text-amber-300">
            BuildTrack 3D Prototype House Matching Sandbox (Development Only)
          </h1>
          <p className="text-xs text-slate-400">
            หน้าทดลองจับคู่โมเดลบ้านต้นแบบ 3D (single-storey-prototype.glb &amp; two-storey-prototype.glb) กับแปลงและจุดยืนโฟร์แมน (foreman_anchor) — เปิด/ปิดย้อนกลับได้ทันที ไม่แตะฐานข้อมูลจริง
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto">
        <LivingSiteSimulation
          selectedProject={{ id: 'demo_prototype_sandbox', name: 'โครงการทดลองโมเดลบ้านต้นแบบ 3D' }}
          initialPrototypeExperiment={{
            enabled: true,
            stageMode: 'completed_only',
            allowProvisionalFloorCountMatch: true
          }}
        />
      </div>
    </div>
  );
}
