using UnrealBuildTool;
public class KijishiroLabTarget : TargetRules
{
    public KijishiroLabTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.V8;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
        ExtraModuleNames.Add("KijishiroLab");
    }
}
