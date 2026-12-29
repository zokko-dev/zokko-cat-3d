using UnrealBuildTool;
public class KijishiroLabEditorTarget : TargetRules
{
    public KijishiroLabEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.V8;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
        ExtraModuleNames.Add("KijishiroLab");
    }
}
