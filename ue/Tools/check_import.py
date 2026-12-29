"""取り込み結果の検査：骨の並び・原寸・向き・クリップの長さと骨位置（Blender 側の値との突き合わせ）"""
import json, os, unreal as u
B='/Game/Kijishiro'; A=u.EditorAssetLibrary; ed=u.get_editor_subsystem(u.SkeletalMeshEditorSubsystem); log=lambda *a:u.log('KIJI '+' '.join(str(x) for x in a))
body=A.load_asset(B+'/Mesh/SK_Kiji'); bones=ed.list_bones(body); log('bones',len(bones),[b.export_text() for b in bones[:3]])
ext=u.AnimPoseExtensions; da=A.load_asset(B+'/DA_Kijishiro'); ref=json.load(open(os.environ['KIJI_ARGS'].split()[0])) if os.environ.get('KIJI_ARGS') else {}
worst=0; n=0
for p in sorted(A.list_assets(B+'/Anim')):
    s=A.load_asset(p)
    if not isinstance(s,u.AnimSequence): continue
    name=str(s.get_name())[3:]; L=s.get_play_length(); n+=1; r=ref.get(name)
    keys=s.get_editor_property('number_of_sampled_keys') if n<0 else u.AnimationLibrary.get_num_frames(s)
    for f,exp in (r or {}).get('pose',{}).items():
        pose=ext.get_anim_pose_at_time(s,int(f)/60,u.AnimPoseEvaluationOptions())
        for b,q in exp.items():
            t=ext.get_bone_pose(pose,b,u.AnimPoseSpaces.WORLD); d=(t.translation-u.Vector(*q)).length(); worst=max(worst,d)
            if d>.05: log('ずれ',name,f,b,round(d,3),t.translation,q)
            assert abs(t.scale3d.x-1)<.02 or b in('ribcage','belly'),(name,b,t.scale3d)
    if r and abs(L*60-r['frames'])>.01: log('長さが違う',name,L*60,r['frames'])
    if n<4: log(name,'sec',round(L,3),'frames',keys)
log('clips',n,'worst bone error cm',round(worst,4))
