#include "KijishiroCat.h"

#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimNodeBase.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimationPoseData.h"
#include "AnimationRuntime.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/CapsuleComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/LocalLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "GroomAsset.h"
#include "GroomBindingAsset.h"
#include "GroomComponent.h"
#include "SceneManagement.h"
#include "UObject/UObjectIterator.h"

namespace
{
    const FVector Fore(1, 0, 0), Right(0, 1, 0), Up(0, 0, 1);
    float Ease(float X) { return FMath::SmoothStep(0.f, 1.f, X); }
    /** フレーム時間によらない追従 */
    template<class T> T Chase(T From, T To, float Dt, float HalfLife) { return FMath::Lerp(From, To, 1 - FMath::Pow(.5f, Dt / HalfLife)); }
}

// ---------------------------------------------------------------- 姿勢の計算（ワーカースレッド）
struct FKijiProxy final : FAnimInstanceProxy
{
    explicit FKijiProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance) {}
    FKijiPose Pose;
    TMap<FName, FQuat> Rest;                      // 静止姿勢での部品空間の向き

    virtual void PreUpdate(UAnimInstance* Instance, float Dt) override
    {
        FAnimInstanceProxy::PreUpdate(Instance, Dt);
        if (const auto* Cat = Cast<AKijishiroCat>(Instance->GetOwningActor())) Pose = Cat->GetPose();
        const USkeletalMesh* Mesh = Instance->GetSkelMeshComponent()->GetSkeletalMeshAsset();
        if (Rest.Num() || !Mesh) return;
        const FReferenceSkeleton& Bones = Mesh->GetRefSkeleton();
        for (int32 I = 0; I < Bones.GetNum(); ++I)
        {
            const int32 P = Bones.GetParentIndex(I);
            const FQuat Q = Bones.GetRefBonePose()[I].GetRotation();
            Rest.Add(Bones.GetBoneName(I), P < 0 ? Q : Rest[Bones.GetBoneName(P)] * Q);
        }
    }

    static void Sample(FPoseContext& Out, const UAnimSequence* Clip, float Time, bool bLoop)
    {
        FAnimationPoseData Data(Out);
        Clip->GetAnimationPose(Data, FAnimExtractContext(double(Time), false, {}, bLoop));
    }
    static void Blend(FPoseContext& Out, const UAnimSequence* Clip, float Time, bool bLoop, float Weight)
    {
        if (!Clip || Weight <= 0) return;
        if (Weight >= 1) return Sample(Out, Clip, Time, bLoop);
        FPoseContext Other(Out);
        Other.ResetToRefPose();
        Sample(Other, Clip, Time, bLoop);
        FAnimationPoseData To(Out), From(Other);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(To, From, 1 - Weight);
    }

    virtual bool Evaluate(FPoseContext& Out) override
    {
        Out.ResetToRefPose();
        Blend(Out, Pose.A, Pose.TimeA, true, 1);
        Blend(Out, Pose.B, Pose.TimeB, true, Pose.Mix);
        Blend(Out, Pose.PrevAction, Pose.PrevTime, false, Pose.PrevWeight);
        Blend(Out, Pose.Action, Pose.ActionTime, Pose.bActionLoop, Pose.ActionWeight);
        const FBoneContainer& Bones = Out.Pose.GetBoneContainer();
        const auto Find = [&](FName Name)
        {
            const int32 I = Bones.GetPoseBoneIndexForBoneName(Name);
            return I == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE) : Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(I));
        };
        for (const FKijiTwist& T : Pose.Twists)
        {
            const FCompactPoseBoneIndex I = Find(T.Bone);
            const FQuat* Q = Rest.Find(T.Bone);
            if (!I.IsValid() || !Q) continue;
            const FVector Axis = Q->UnrotateVector(T.Axis).GetSafeNormal();
            Out.Pose[I].SetRotation((Out.Pose[I].GetRotation() * FQuat(Axis, FMath::DegreesToRadians(T.Degrees))).GetNormalized());
        }
        // 絵画調では頭と目をわずかに大きくする。ひげ・歯・耳は頭の子なので付いてくる
        const auto Grow = [&](FName Name, float K) { if (const FCompactPoseBoneIndex I = Find(Name); I.IsValid()) Out.Pose[I].SetScale3D(Out.Pose[I].GetScale3D() * K); };
        if (Pose.Head != 1) Grow("head", Pose.Head);
        if (Pose.Eye != 1) for (const TCHAR* Name : {TEXT("eye_l"), TEXT("eye_r"), TEXT("lid_up_l"), TEXT("lid_up_r"), TEXT("lid_lo_l"), TEXT("lid_lo_r")}) Grow(Name, Pose.Eye);
        // 胸郭の骨は息に合わせて広げる。クリップにも同じ動きが入っているので、足さずに置き換える
        if (const FCompactPoseBoneIndex I = Find("ribcage"); I.IsValid() && Pose.Life > 0)
            Out.Pose[I].SetScale3D(FMath::Lerp(Out.Pose[I].GetScale3D(), FVector(1) + FVector(.014, .010, .004) * Pose.Breath, FMath::Min(1.f, Pose.Life)));
        // 関節の補正シェイプ：混ぜ終わった姿勢の角度から決めるので、どのクリップの組み合わせでも効く
        if (Pose.Set) for (const FKijiFix& F : Pose.Set->Fixes)
        {
            double Sum = 0, All = 0, Product = 1;
            for (int32 K = 0; K < F.Bones.Num(); ++K)
            {
                const FCompactPoseBoneIndex I = Find(F.Bones[K]);
                if (!I.IsValid()) { All = 0; break; }
                const FQuat Q = Out.Pose.GetRefPose(I).GetRotation().Inverse() * Out.Pose[I].GetRotation();
                const FVector V = F.Full[K];                 // 軸は 1 本だけ 0 でない。右手系→左手系で X と Z の符号が逆になる
                const double Part = V.X != 0 ? -Q.X : V.Y != 0 ? Q.Y : -Q.Z, Limit = V.X + V.Y + V.Z;
                Sum += FMath::UnwindDegrees(FMath::RadiansToDegrees(2 * FMath::Atan2(Part, Q.W))) * FMath::Sign(Limit);
                All += FMath::Abs(Limit);
                Product *= FMath::Clamp(FMath::UnwindDegrees(FMath::RadiansToDegrees(2 * FMath::Atan2(Part, Q.W))) / Limit, 0., 1.);
            }
            if (All <= 0) continue;
            const double X = F.bProduct ? Product : Sum / All;
            double W = FMath::Pow(FMath::Clamp((X - F.A0) / (F.A1 - F.A0), 0., 1.), double(F.Power));
            if (F.B1 > F.B0) W *= 1 - FMath::Clamp((X - F.B0) / (F.B1 - F.B0), 0., 1.);
            Out.Curve.Set(F.Morph, W);
            Out.Curve.SetFlags(F.Morph, UE::Anim::ECurveElementFlags::MorphTarget);
        }
        return true;
    }
};

FAnimInstanceProxy* UKijishiroAnim::CreateAnimInstanceProxy() { return new FKijiProxy(this); }
void UKijishiroAnim::DestroyAnimInstanceProxy(FAnimInstanceProxy* Proxy) { delete static_cast<FKijiProxy*>(Proxy); }

// ---------------------------------------------------------------- 組み立て
AKijishiroCat::AKijishiroCat()
{
    PrimaryActorTick.bCanEverTick = true;
    GetCapsuleComponent()->InitCapsuleSize(9, 13);
    GetMesh()->SetRelativeLocation(FVector(0, 0, -13));
    GetMesh()->SetAnimInstanceClass(UKijishiroAnim::StaticClass());
    GetMesh()->bEnableUpdateRateOptimizations = true;
    GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Cards = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("Cards"));
    Cards->SetupAttachment(GetMesh());
    Cards->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Tufts = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("Tufts"));
    Tufts->SetupAttachment(GetMesh());
    Tufts->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Tufts->SetVisibility(false);
    Tufts->SetCastShadow(false);                   // 影は体だけで落とす。毛束が影を落とすと鱗のように見える
    Tufts->bCastContactShadow = false;
    Groom = CreateDefaultSubobject<UGroomComponent>(TEXT("Groom"));
    Groom->SetupAttachment(GetMesh());
    // 毛の物理はアセット側で用意しておき、使う・使わないはここで決める（既定は使わない）
    Groom->SimulationSettings.bOverrideSettings = true;
    Groom->SimulationSettings.SolverSettings.bEnableSimulation = false;
    Boom = CreateDefaultSubobject<USpringArmComponent>(TEXT("Boom"));
    Boom->SetupAttachment(GetCapsuleComponent());
    Boom->TargetArmLength = 95;
    Boom->SocketOffset = FVector(0, 0, 14);
    Boom->bUsePawnControlRotation = true;
    Boom->bEnableCameraLag = true;
    Boom->ProbeSize = 4;
    Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    Camera->SetupAttachment(Boom);
    Camera->SetFieldOfView(60);

    bUseControllerRotationYaw = false;
    UCharacterMovementComponent* Legs = GetCharacterMovement();
    Legs->bOrientRotationToMovement = true;
    Legs->RotationRate = FRotator(0, 420, 0);
    Legs->MaxAcceleration = 700;
    Legs->BrakingDecelerationWalking = 500;
    Legs->JumpZVelocity = 480;                     // 約 1.2 m
    Legs->MaxStepHeight = 9;
    Legs->SetWalkableFloorAngle(50);
}

void AKijishiroCat::OnConstruction(const FTransform& Transform)
{
    Super::OnConstruction(Transform);
    ApplySet();
    ApplyStyle();
}

void AKijishiroCat::ApplySet()
{
    if (!Set || GetMesh()->GetSkeletalMeshAsset() == Set->Body) return;
    GetMesh()->SetSkeletalMesh(Set->Body);
    GetMesh()->SetForcedLOD(0);
    Cards->SetSkeletalMesh(Set->Cards);
    Cards->SetLeaderPoseComponent(GetMesh());
    Cards->SetVisibility(false);
    Groom->SetGroomAsset(Set->Groom, Set->Binding);
    bStrands = Set->Groom != nullptr;
    bPainted = false;
}

// ---------------------------------------------------------------- 画風
void AKijishiroCat::SetStyle(EKijiStyle NewStyle)
{
    if (Style == NewStyle) return;
    Style = NewStyle;
    ApplyStyle();
    OnStyleChanged.Broadcast(Style);
}

/** 体の材質を差し替え、毛（ストランドとカード）と毛束を入れ替える。写実へ戻すと、元の上書き材質も含めて前の状態に戻る */
void AKijishiroCat::ApplyStyle()
{
    const bool bWant = Style == EKijiStyle::Painted && Set && !Set->Tufts.IsNull() && Set->Paint.Num() > 0;
    if (bWant == bPainted) return;
    bPainted = bWant;
    USkeletalMeshComponent* Skin = GetMesh();
    if (bWant)
    {
        // エディターで保存した絵画調の材質が「元の材質」に紛れ込まないようにする
        Before.Reset();
        for (UMaterialInterface* M : Skin->OverrideMaterials)
        {
            bool bOurs = false;
            for (const auto& [Slot, Paint] : Set->Paint) bOurs |= M && Paint.ToSoftObjectPath() == FSoftObjectPath(M);
            Before.Add(bOurs ? nullptr : M);
        }
        const TArray<FName> Slots = Skin->GetMaterialSlotNames();
        for (int32 I = 0; I < Slots.Num(); ++I)
            if (const auto* Paint = Set->Paint.Find(Slots[I])) if (UMaterialInterface* M = Paint->LoadSynchronous()) { Loaded.AddUnique(M); Skin->SetMaterial(I, M); }
        USkeletalMesh* Mesh = Set->Tufts.LoadSynchronous();
        Loaded.AddUnique(Mesh);
        Tufts->SetSkeletalMesh(Mesh);
        Tufts->SetLeaderPoseComponent(Skin);
        bStrands = false;
        NextKey = 0;
        HeadGrow = 1;
        PaintLight(0);
    }
    else
    {
        for (int32 I = 0; I < Skin->OverrideMaterials.Num(); ++I) Skin->SetMaterial(I, Before.IsValidIndex(I) ? Before[I] : nullptr);
        if (!Before.ContainsByPredicate([](const auto& M) { return M != nullptr; })) Skin->EmptyOverrideMaterials();
        Tufts->SetLeaderPoseComponent(nullptr);
        Tufts->SetSkeletalMesh(nullptr);
        bStrands = Set && Set->Groom;
        Pose.Head = Pose.Eye = 1;
    }
    Skin->SetCastContactShadow(!bWant);             // 毛が無い肌の上では、ひげの根元の画面空間の影が黒い短冊に見える
    Tufts->SetVisibility(bWant);
    Cards->SetVisibility(false);
    Groom->SetVisibility(bStrands);
}

/** 絵画調の材質へ、いちばん強い平行光の向きと強さ、陰に足す明るさを渡す。
 *  材質は標準の光で照らされるので、ここで渡すのは「どこを段の境目にするか」と「陰をどこまで沈めないか」だけ。
 *  平行光が無い場面では 0 を渡し、材質は普通の法線・普通の明るさに戻る */
void AKijishiroCat::PaintLight(float Dt)
{
    const UWorld* World = GetWorld();
    if (!World) return;
    if (Clock >= NextKey)
    {
        NextKey = Clock + .1f;
        float Best = 0, SkyGain = 0, SkyLux = 0;
        FLinearColor SkyColor = FLinearColor::White;
        ToKey = FVector::ZeroVector;
        KeyLight = SkyFill = FLinearColor::Black;
        for (TObjectIterator<ULightComponentBase> It; It; ++It)
        {
            if (It->GetWorld() != World || !It->IsRegistered() || !It->bAffectsWorld || !It->IsVisible()) continue;
            if (const auto* Sky = Cast<USkyLightComponent>(*It)) { SkyGain += Sky->Intensity; continue; }
            const auto* Sun = Cast<UDirectionalLightComponent>(*It);
            if (!Sun || Sun->Intensity <= 0) continue;
            const FVector To = -Sun->GetForwardVector();
            const float Rise = To.Z;
            FLinearColor C = Sun->GetColoredLightBrightness();
            if (Sun->bAtmosphereSunLight)
            {
                // 空からの照度は平行光の強さと高さに比例する。大気を通った分の減衰と色づきは、気団の厚さで近似する
                if (Rise > 0) SkyLux += Sun->Intensity * (.007f + .14f * FMath::Sqrt(Rise));
                else if (Rise > -.12f) SkyLux += Sun->Intensity * .007f * FMath::Exp(66 * Rise);
                const float Mass = 1 / (FMath::Max(Rise, 0.f) + .15f * FMath::Pow(FMath::RadiansToDegrees(FMath::Asin(FMath::Max(Rise, 0.f))) + 3.885f, -1.253f));
                C *= Rise > -.01f ? FLinearColor(FMath::Exp(-.062f * Mass), FMath::Exp(-.142f * Mass), FMath::Exp(-.271f * Mass)) : FLinearColor::Black;
            }
            if (const float E = C.GetLuminance(); E > Best) { Best = E; KeyLight = C; ToKey = To; }
        }
        SkyFill = FLinearColor(.86f, .97f, 1.25f) * (SkyLux * SkyGain);
        const FVector At = GetMesh()->Bounds.Origin;
        FCollisionQueryParams Query(SCENE_QUERY_STAT(KijiPaint), false, this);
        const auto Clear = [&](FVector To) { return !World->LineTraceTestByChannel(At, At + To * 20000, ECC_Visibility, Query); };
        KeyOpenWant = Best > 0 && Clear(ToKey) ? 1 : 0;
        if (!Clear(Up)) SkyFill *= .08f;
    }
    KeyOpen = Dt > 0 ? Chase(KeyOpen, KeyOpenWant, Dt, .12f) : KeyOpenWant;
    const FLinearColor Sun = KeyLight * (KeyOpen / PI), Sky = SkyFill * (1 / PI);
    // 直接光を減らし、その分（空の明るさ込みで 1.18 倍）を日なたと陰の両方へ足すと、日なたの明るさを変えずに陰だけが浮く
    const float Direct = Set ? 1 - Set->ShadeLift : 1, Lift = 1.18f * (1 - Direct);
    const float L = Sun.GetLuminance();
    FLinearColor Fill = (Sun * .6f + FLinearColor(L, L, L) * .4f) * Lift + Sky * (1 - Direct);
    const bool bLit = L + Sky.GetLuminance() > 0;
    const FVector4 Key(ToKey.X, ToKey.Y, ToKey.Z, 0), Light(Sun.R, Sun.G, Sun.B, bLit ? Direct : 1), Shade(Fill.R, Fill.G, Fill.B, 0);
    for (USkeletalMeshComponent* C : {GetMesh(), Tufts.Get()})
    {
        C->SetCustomPrimitiveDataVector4(0, Key);
        C->SetCustomPrimitiveDataVector4(4, Light);
        C->SetCustomPrimitiveDataVector4(8, Shade);
    }
    if (!Set) return;
    const bool bTouch = Pose.Action && !bStopping && Set->TrueHead.Contains(ActionName);
    HeadGrow = bHeld ? !bTouch : Chase(HeadGrow, bTouch ? 0.f : 1.f, Dt, .15f);
    Pose.Head = FMath::Lerp(1.f, Set->HeadScale, HeadGrow);
    Pose.Eye = Set->EyeScale;
}

void AKijishiroCat::BeginPlay()
{
    Super::BeginPlay();
    ApplySet();
    ApplyStyle();
    if (Set && Set->Body)
        for (const UMorphTarget* M : Set->Body->GetMorphTargets()) if (M) Morphs.Add(M->GetFName(), true);
    if (bStrands && bSimulateFur) Groom->SetEnableSimulation(true);
}

bool AKijishiroCat::Morph(FName Name, float Value)
{
    if (!Morphs.Contains(Name)) return false;
    GetMesh()->SetMorphTarget(Name, Value);
    return true;
}

void AKijishiroCat::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!Set) return;
    Clock += Dt;
    Move(Dt);
    Pose.Twists.Reset();
    Animate(Dt);
    Live(Dt);
    Dilate(Dt);
    ApplyStyle();                                   // Style を直に書き換えたときのため
    if (bPainted) PaintLight(Dt);
    SwitchLod(Dt);
}

// ---------------------------------------------------------------- 移動とクリップ
void AKijishiroCat::Move(float Dt)
{
    if (const APlayerController* PC = Cast<APlayerController>(GetController()))
    {
        const auto Key = [PC](FKey K) { return PC->IsInputKeyDown(K) ? 1.f : 0.f; };
        const FVector2D Stick(Key(EKeys::W) - Key(EKeys::S) + PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftY),
                              Key(EKeys::D) - Key(EKeys::A) + PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX));
        const FRotator Yaw(0, PC->GetControlRotation().Yaw, 0);
        const bool bRun = PC->IsInputKeyDown(EKeys::LeftShift) || PC->IsInputKeyDown(EKeys::Gamepad_RightTrigger);
        const FKijiClip *Fast = Set->Clips.Find(Set->Gaits.Last()), *Slow = Set->Clips.Find(Set->Gaits[FMath::Min(1, Set->Gaits.Num() - 1)]);
        GetCharacterMovement()->MaxWalkSpeed = bRun ? (Fast ? Fast->Speed : 400) : (Slow ? Slow->Speed * 1.15f : 60);
        AddMovementInput(Yaw.RotateVector(Fore), Stick.X);
        AddMovementInput(Yaw.RotateVector(Right), Stick.Y);
        float X = 0, Y = 0;
        PC->GetInputMouseDelta(X, Y);
        const_cast<APlayerController*>(PC)->AddYawInput(X);
        const_cast<APlayerController*>(PC)->AddPitchInput(-Y);
        if (PC->WasInputKeyJustPressed(EKeys::SpaceBar) || PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Bottom)) Jump();
        if (PC->WasInputKeyJustPressed(EKeys::T)) SetStyle(Style == EKijiStyle::Painted ? EKijiStyle::Realistic : EKijiStyle::Painted);
    }
    Speed = Chase(Speed, float(GetVelocity().Size2D()), Dt, .06f);
}

void AKijishiroCat::Animate(float Dt)
{
    // 速さを挟む 2 つの歩法を、歩幅も混ぜながら同じ位相で回す
    const FKijiClip *Low = nullptr, *High = nullptr;
    for (FName Name : Set->Gaits)
        if (const FKijiClip* C = Set->Clips.Find(Name); C && C->Sequence) { High = C; if (C->Speed > Speed) break; Low = C; }
    if (!Low) Low = High;
    if (!Low) return;
    Pose.A = Low->Sequence;
    Pose.B = High->Sequence;
    Pose.Mix = High->Speed > Low->Speed ? FMath::Clamp((Speed - Low->Speed) / (High->Speed - Low->Speed), 0.f, 1.f) : 0;
    const float LA = Low->Sequence->GetPlayLength(), LB = High->Sequence->GetPlayLength();
    if (Low->Speed <= 0)                            // 静止↔歩き出し。待機は自分の速さで流す
    {
        Pose.Mix = Ease(FMath::Min(1.f, Pose.Mix * 1.6f));
        Phase = FMath::Frac(Phase + Dt * FMath::Max(Speed, .35f * High->Speed * Pose.Mix) / FMath::Max(1.f, High->Speed * LB));
        Pose.TimeA = FMath::Fmod(Clock, LA);
        Pose.TimeB = Phase * LB;
    }
    else
    {
        Phase = FMath::Frac(Phase + Dt * Speed / FMath::Max(1.f, FMath::Lerp(Low->Speed * LA, High->Speed * LB, Pose.Mix)));
        Pose.TimeA = Phase * LA;
        Pose.TimeB = Phase * LB;
    }
    if (!Pose.Action) return;
    const float Length = Pose.Action->GetPlayLength();
    if (!bHeld)
    {
        Pose.ActionTime += Dt;
        if (Pose.bActionLoop) Pose.ActionTime = FMath::Fmod(Pose.ActionTime, Length);
        else if (Pose.ActionTime > Length - .2f) bStopping = true;
        Pose.ActionWeight = FMath::Clamp(Pose.ActionWeight + Dt / (bStopping ? -.2f : .18f), 0.f, 1.f);
        if (bStopping && Pose.ActionWeight <= 0) { Pose.Action = nullptr; ActionName = NAME_None; }
    }
    if (Pose.PrevAction && Pose.ActionWeight >= 1) Pose.PrevAction = nullptr;
}

bool AKijishiroCat::PlayClip(FName Name, float BlendIn)
{
    const FKijiClip* C = Set ? Set->Clips.Find(Name) : nullptr;
    if (!C || !C->Sequence) return false;
    if (ActionName == Name && !bStopping) return true;
    Pose.PrevAction = Pose.Action; Pose.PrevTime = Pose.ActionTime; Pose.PrevWeight = Pose.ActionWeight;
    Pose.Action = C->Sequence; Pose.ActionTime = 0; Pose.bActionLoop = C->bLoop;
    Pose.ActionWeight = BlendIn > 0 ? 0 : 1;
    ActionName = Name;
    bHeld = bStopping = false;
    return true;
}

void AKijishiroCat::StopClip() { bStopping = true; bHeld = false; }

void AKijishiroCat::HoldPose(FName Name, float Seconds)
{
    if (!PlayClip(Name, 0)) return;
    Pose.PrevAction = nullptr;
    Pose.ActionWeight = 1;
    Pose.ActionTime = Seconds;
    bHeld = true;
}

// ---------------------------------------------------------------- 待機の微動
void AKijishiroCat::Twist(FName Bone, FVector Axis, float Degrees)
{
    if (FMath::Abs(Degrees) > .01f) Pose.Twists.Add({Bone, Axis, Degrees});
}

/** 左右の骨に同じ動きを付ける。軸は左で書き、右は鏡写しにする（正の角度は左右で同じ意味） */
void AKijishiroCat::Pair(const TCHAR* Bone, FVector AxisL, float L, float R)
{
    Twist(*FString::Printf(TEXT("%s_l"), Bone), AxisL, L);
    Twist(*FString::Printf(TEXT("%s_r"), Bone), FVector(-AxisL.X, AxisL.Y, -AxisL.Z), R);
}

/** 頭から見た向き。X=右へ, Y=上へ（度） */
FVector2D AKijishiroCat::AimAt(FVector Where) const
{
    const FVector D = GetActorTransform().InverseTransformVectorNoScale(Where - GetMesh()->GetBoneLocation("head"));
    return FVector2D(FMath::RadiansToDegrees(FMath::Atan2(D.Y, D.X)), FMath::RadiansToDegrees(FMath::Atan2(D.Z, D.Size2D())));
}

void AKijishiroCat::LookAt(FVector Where, float Seconds) { Focus = Where; GazeUntil = Clock + Seconds; NextGaze = Clock; }

void AKijishiroCat::Relax()
{
    GazeUntil = HearUntil = BlinkAt = FlickAt[0] = FlickAt[1] = -9;
    GazeWant = HeadWant = EarWant[0] = EarWant[1] = FVector2D::ZeroVector;
    NextGaze = NextTurn[0] = NextTurn[1] = NextBlink = NextFlick = Clock + 2;
    GlanceAt = GlanceUntil = -9;
    NextGlance = Clock + 3;
}

void AKijishiroCat::HearSound(FVector Where, float Loudness)
{
    Heard = Where; HeardLoud = Loudness; HearAt = Clock; HearUntil = Clock + 1.1f + Loudness;
}

void AKijishiroCat::Live(float Dt)
{
    const FKijiClip* Playing = Pose.Action ? Set->Clips.Find(ActionName) : nullptr;
    const float Gain = Life * (Playing ? FMath::Lerp(1.f, Playing->Life, Pose.ActionWeight) : 1.f);
    const auto Take = [&](float& Next, float Low, float High)
    {
        if (Clock < Next || Clock < Quiet) return false;
        Next = Clock + Dice.FRandRange(Low, High);
        Quiet = Clock + Dice.FRandRange(.18f, .7f);
        return true;
    };

    // 呼吸：安静時は毎分 24 回ほど。走ったあとは速く深くなり、ゆっくり戻る
    Effort = Chase(Effort, FMath::Clamp(Speed / 250.f, 0.f, 1.f), Dt, Speed > 60 ? 3.f : 9.f);
    BreathPhase = FMath::Frac(BreathPhase + Dt * FMath::Lerp(.40f, 1.7f, Effort));
    const float In = BreathPhase < .42f ? Ease(BreathPhase / .42f) : 1 - Ease((BreathPhase - .42f) / .46f);
    Pose.Breath = In * FMath::Lerp(.75f, 1.f, Effort) * FMath::Min(1.f, Life);
    Pose.Life = Life;
    Pose.Set = Set;
    Morph("breathe", Pose.Breath);

    // 瞬き：猫は人よりずっと少ない（人と見つめ合う場面の実測で毎分 4 回ほど）。間隔は大きくばらつかせる
    const auto StartBlink = [&](bool bSlow)
    {
        bSlowBlink = bSlow; BlinkAt = Clock; BlinkLength = bSlow ? 3.4f : Dice.FRandRange(.22f, .34f);
        BlinkDepth = !bSlow && Dice.FRand() < .12f ? .55f : 1;
        NextBlink = Clock + BlinkLength + (!bSlow && Dice.FRand() < .04f ? .08f : Mood == EKijiMood::Alert ? Dice.FRandRange(9, 30) : Dice.FRandRange(5, 23));
    };
    if (Take(NextBlink, 5, 23)) StartBlink(Mood != EKijiMood::Alert && Speed < 8 && Dice.FRand() < .16f);
    const float B = (Clock - BlinkAt) / BlinkLength;
    float Blink = 0;
    if (B >= 0 && B <= 1)
    {
        if (bSlowBlink)                              // ゆっくりした瞬き：半分閉じるのを 2 回はさんでから、長めに閉じる（親しみの合図）
        {
            static const FVector2f Slow[] = {{0, 0}, {.08f, .55f}, {.17f, .12f}, {.24f, .12f}, {.33f, .65f}, {.42f, .18f}, {.48f, .18f}, {.60f, 1}, {.78f, 1}, {1, 0}};
            for (int32 K = 1; K < UE_ARRAY_COUNT(Slow); ++K)
                if (B <= Slow[K].X) { Blink = FMath::Lerp(Slow[K - 1].Y, Slow[K].Y, Ease((B - Slow[K - 1].X) / (Slow[K].X - Slow[K - 1].X))); break; }
        }
        else Blink = B < .32f ? Ease(B / .32f) : B < .45f ? 1 : 1 - Ease((B - .45f) / .55f);
    }
    Blink = BlinkHold >= 0 ? BlinkHold : Blink * BlinkDepth * FMath::Min(1.f, Gain);

    // 視線：小さな跳躍（サッカード）で移り、遠くを見るときだけ首が遅れて追う
    const bool bLook = Clock < GazeUntil, bListen = Clock < HearUntil && HeardLoud > .5f && Clock > HearAt + .22f;
    const bool bBusy = Speed > 8;
    if (bLook || bListen)
    {
        const FVector2D Aim = AimAt(bLook ? Focus : Heard);
        HeadWant = FVector2D(FMath::Clamp(Aim.X * .72, -62., 62.), FMath::Clamp(Aim.Y * .7, -28., 34.));
        GazeWant = FVector2D(FMath::Clamp(Aim.X - Head.X, -22., 22.), FMath::Clamp(Aim.Y - Head.Y, -14., 14.));
        NextGaze = FMath::Max(NextGaze, Clock + .3f);
    }
    else if (bBusy && Clock < GlanceUntil)
    {
        const bool bHeadToo = Clock > GlanceAt + .10f;
        HeadWant = bHeadToo ? FVector2D(FMath::Clamp(Glance.X * .72, -30., 30.), Glance.Y * .7) : FVector2D::ZeroVector;
        GazeWant = FVector2D(FMath::Clamp(Glance.X - Head.X, -18., 18.), FMath::Clamp(Glance.Y - Head.Y, -10., 10.));
    }
    else if (bBusy && Speed < 120 && Clock > NextGlance)
    {
        // 小走りでは控えめに。走っているときは前だけを見る
        const float Half = Speed > 70 ? .5f : 1;
        Glance = FVector2D(Dice.FRandRange(18, 45) * (Dice.FRand() < .5f ? -1 : 1), Dice.FRandRange(-10, 12)) * Half;
        GlanceAt = Clock; GlanceUntil = Clock + Dice.FRandRange(.5f, 1.2f); NextGlance = GlanceUntil + Dice.FRandRange(2.5f, 7);
        for (int32 S = 0; S < 2; ++S) if (Clock >= HearUntil) { EarWant[S] = FVector2D(FMath::Clamp(Glance.X * (S ? 1 : -1) * .5, -8., 24.), 3); NextTurn[S] = GlanceUntil + .2f; }
        if (Clock > BlinkAt + 5 && Dice.FRand() < .25f) StartBlink(false);      // 視線を大きく移すときに瞬きやすい
    }
    else if (Take(NextGaze, .35f, 2.8f))
    {
        const bool bWide = !bBusy && Dice.FRand() < (Mood == EKijiMood::Alert ? .38f : .17f);
        GazeWant = bWide ? FVector2D(Dice.FRandRange(-18, 18), Dice.FRandRange(-7, 9))
                         : (GazeWant * .6 + FVector2D(Dice.FRandRange(-2.4f, 2.4f), Dice.FRandRange(-1.3f, 1.3f)));
        if (bWide && Clock > BlinkAt + 5 && Dice.FRand() < .25f) StartBlink(false);
        if (bBusy || bWide || Dice.FRand() < .2f) HeadWant = bBusy ? FVector2D::ZeroVector : HeadWant * .35 + GazeWant * Dice.FRandRange(.5f, 1.3f);
    }
    Gaze = Chase(Gaze, GazeWant, Dt, .012f);
    Head = Chase(Head, HeadWant, Dt, .16f);
    const FVector2D G = Gaze * Gain, H = Head * Gain;
    for (const auto& [Bone, Part] : {TPair<FName, float>{"neck_01", .2f}, {"neck_02", .3f}, {"head", .5f}})
    {
        Twist(Bone, Up, H.X * Part);
        Twist(Bone, Right, -H.Y * Part);
    }
    for (const TCHAR* Eye : {TEXT("eye_l"), TEXT("eye_r")}) { Twist(Eye, Up, G.X); Twist(Eye, Right, -G.Y); }
    // まぶたは眼球の上下に付いていき、瞬きで閉じる
    const float Upper = FMath::Lerp(-.55f * G.Y, Set->LidDegrees.X, Blink), Lower = FMath::Lerp(-.35f * G.Y, -Set->LidDegrees.Y, Blink);
    Pair(TEXT("lid_up"), Set->LidAxisL, Upper, Upper);
    Pair(TEXT("lid_lo"), Set->LidAxisL, Lower, Lower);

    // 耳：左右別々に向きを変え、音のほうへは近い耳が先に回る。ときどき小さく弾く
    for (int32 S = 0; S < 2; ++S)
    {
        const float Side = S ? 1 : -1;
        if (Clock < HearUntil)
        {
            const FVector2D Aim = AimAt(Heard);
            const bool bNear = Aim.X * Side >= 0;
            if (Clock > HearAt + (bNear ? .04f : .19f)) EarWant[S] = FVector2D(FMath::Clamp(Aim.X * Side * .55, -10., double(Set->EarTurn)), bNear ? 8 : 3);
        }
        else if (Take(NextTurn[S], 1.6f, 7.f))
            EarWant[S] = FVector2D(Dice.FRand() < .35f ? Dice.FRandRange(8, 28) : Dice.FRandRange(-6, 8), Dice.FRandRange(-3, 5));
        const float Flat = Mood == EKijiMood::Irritated ? .6f * Set->EarTurn : 0;
        Ear[S] = Chase(Ear[S], EarWant[S] + FVector2D(Flat, -Flat * .5f), Dt, .045f);
    }
    if (Take(NextFlick, 5.f, 17.f)) FlickAt[Dice.RandRange(0, 1)] = Clock;
    const auto Flick = [&](int32 S) { const float T = Clock - FlickAt[S]; return T < 0 || T > .34f ? 0 : 24 * FMath::Sin(T * 2 * PI / .17f) * (1 - T / .34f); };
    for (int32 S = 0; S < 2; ++S)
    {
        const float Side = S ? 1 : -1, F = Flick(S);
        const FString Tag = S ? TEXT("_r") : TEXT("_l");
        Twist(*(TEXT("ear_01") + Tag), Up, Side * (Ear[S].X * .8f + F) * Gain);      // 外へ向ける
        Twist(*(TEXT("ear_01") + Tag), Right, -Ear[S].Y * Gain);
        Twist(*(TEXT("ear_02") + Tag), Up, Side * (Ear[S].X * .2f + F * .8f) * Gain);
    }
    // ひげ：注目すると前へ、いら立つと後ろへ
    const float Whisk = ((bLook || bListen || Mood == EKijiMood::Alert) ? 9 : Mood == EKijiMood::Irritated ? -11 : 0) + 1.3f * FMath::PerlinNoise1D(Clock * .7f) * 2;
    MoodBlend = Chase(MoodBlend, Whisk, Dt, .12f);
    Pair(TEXT("whisker"), Up, MoodBlend * Gain, -MoodBlend * Gain);

    // 尾：根元から先へ遅れて伝わる波。気分で速さ・大きさ・休みを変える
    const float Hz = Mood == EKijiMood::Irritated ? 1.05f : Mood == EKijiMood::Alert ? .55f : .17f;
    const float Size = Mood == EKijiMood::Irritated ? 15 : Mood == EKijiMood::Alert ? 4 : Mood == EKijiMood::Friendly ? 5 : 6;
    if (Take(NextTail, 1.5f, 6.f)) TailWant = Mood == EKijiMood::Irritated ? Dice.FRandRange(.7f, 1.2f) : Dice.FRand() < .45f ? 0 : Dice.FRandRange(.35f, 1.f);
    TailGain = Chase(TailGain, TailWant, Dt, .55f);
    TailPhase += Dt * Hz;
    for (int32 I = 0; I < 8; ++I)
    {
        const float Along = (I + 1) / 8.f, Tip = Mood == EKijiMood::Irritated ? .5f + .5f * Along : Along * Along * 1.6f;
        const FName Bone(*FString::Printf(TEXT("tail_%02d"), I + 1));
        Twist(Bone, Up, Size * Tip * TailGain * Gain * FMath::Sin(2 * PI * (TailPhase - .11f * I)));
        if (Mood == EKijiMood::Friendly && Speed < 80) Twist(Bone, Right, (I < 2 ? 26 : I < 6 ? 2 : -14) * Gain);
    }
}

// ---------------------------------------------------------------- 瞳孔
/** 目元の照度の見積もり。シーンの色を GPU から読み戻さず、光源の設定から計算する。
 *  太陽＝強さ×大気の減衰×向き×遮蔽（線判定 1 本）、空＝太陽の高さから求めた晴天の拡散光、
 *  点光源＝光度÷距離²×遮蔽。壁や床の照り返しと、発光する材質は入らない。 */
float AKijishiroCat::EstimateEyeLux() const
{
    if (LuxOverride >= 0) return LuxOverride;
    const UWorld* World = GetWorld();
    const FVector Eye = GetMesh()->GetBoneLocation("head") + GetActorForwardVector() * 4;
    const FVector Face = GetActorQuat().RotateVector(FRotator(Head.Y, Head.X, 0).Vector());
    FCollisionQueryParams Query(SCENE_QUERY_STAT(KijiEye), false, this);
    const auto Open = [&](FVector To) { return !World->LineTraceTestByChannel(Eye, To, ECC_Visibility, Query); };
    float Total = 0, SunHeight = -1;
    float SkyGain = 0;
    for (TObjectIterator<ULightComponentBase> It; It; ++It)
    {
        const ULightComponentBase* Base = *It;
        if (Base->GetWorld() != World || !Base->IsRegistered() || !Base->bAffectsWorld || !Base->IsVisible()) continue;
        if (const auto* Sun = Cast<UDirectionalLightComponent>(Base))
        {
            const FVector To = -Sun->GetForwardVector();
            const float Rise = To.Z, Mass = 1 / FMath::Max(.03f, Rise + .05f);
            const float Air = Sun->bAtmosphereSunLight ? (Rise < -.02f ? 0 : FMath::Exp(-.20f * (Mass - 1))) : 1;
            if (Sun->bAtmosphereSunLight && Sun->AtmosphereSunLightIndex == 0) SunHeight = Rise;
            const float E = Sun->Intensity * Air;
            if (E > .001f && Open(Eye + To * 20000)) Total += E * (.12f + .88f * FMath::Max(0., Face | To));
        }
        else if (const auto* Sky = Cast<USkyLightComponent>(Base)) SkyGain += Sky->Intensity;
        else if (const auto* Lamp = Cast<ULocalLightComponent>(Base))
        {
            const FVector To = Lamp->GetComponentLocation() - Eye;
            const float M2 = FMath::Max(.01f, To.SizeSquared() * 1e-4f);
            if (To.Size() > Lamp->AttenuationRadius) continue;
            const auto* Spot = Cast<USpotLightComponent>(Lamp);
            const float Cone = Spot ? FMath::Cos(FMath::DegreesToRadians(Spot->OuterConeAngle)) : -1;
            if (Spot && (-To.GetSafeNormal() | Spot->GetForwardVector()) < Cone) continue;
            const float Candela = Lamp->Intensity * ULocalLightComponent::GetUnitsConversionFactor(Lamp->IntensityUnits, ELightUnits::Candelas, Cone);
            const float E = Candela / M2 * (.15f + .85f * FMath::Max(0., Face | To.GetSafeNormal()));
            if (E > .01f && Open(Lamp->GetComponentLocation())) Total += E;
        }
    }
    // 晴天の空からの水平面照度（太陽高度の関数）。薄明は 6 度で約 1/1000 に落とす
    const float Sky = SunHeight > 0 ? 800 + 15500 * FMath::Sqrt(SunHeight) : 800 * FMath::Exp(66.f * SunHeight);
    const float Roof = Open(Eye + Up * 2000) ? 1 : .08f;
    return (Total + FMath::Max(.02f, Sky) * SkyGain * .5f * Roof) * LuxScale;
}

void AKijishiroCat::Dilate(float Dt)
{
    if (Clock >= NextLux) { NextLux = Clock + .2f; Lux = EstimateEyeLux(); }
    // 1 lux 以下で開き切り、約 3000 lux で細い縦線になる。興奮すると少し開く
    float Want = 1 - Ease(FMath::LogX(10.f, FMath::Max(Lux, .01f)) / 3.5f);
    Want = FMath::Clamp(Want + (Mood == EKijiMood::Alert || Mood == EKijiMood::Irritated ? .16f : 0) + .018f * FMath::PerlinNoise1D(Clock * 1.7f), 0.f, 1.f);
    Want = FMath::Lerp(PupilBase, 1.f, Want);
    // 縮むのは速く、開くのは遅い
    Pupil = PupilOverride >= 0 ? PupilOverride : Chase(Pupil, Want, Dt, Want < Pupil ? .16f : .8f);
    Morph("pupil_dilate", bPainted ? Pupil + .3f * FMath::Square(1 - Pupil) : Pupil);       // 絵画調の黄色い目で瞳孔が細い線になると、爬虫類のように見える
}

// ---------------------------------------------------------------- 段階の切り替え
void AKijishiroCat::SwitchLod(float Dt)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC || !PC->PlayerCameraManager) return;
    const FMinimalViewInfo& View = PC->PlayerCameraManager->GetCameraCacheView();
    const float Radius = Set->Body ? Set->Body->GetImportedBounds().SphereRadius : 30;
    const float Distance = FMath::Max(1., FVector::Dist(View.Location, GetMesh()->Bounds.Origin));
    int32 W = 16, H = 9;
    PC->GetViewportSize(W, H);
    // UE の ComputeBoundsScreenSize と同じ値（骨メッシュの LOD 設定にそのまま使える）
    ScreenSize = Radius / Distance / FMath::Tan(FMath::DegreesToRadians(View.FOV * .5f)) * FMath::Max(1.f, float(W) / FMath::Max(1, H));
    // 境目で行き来しないよう、戻るときは 6% 余分に近づくまで待つ
    const FVector& Cut = Set->LodSizes;
    const auto Level = [&](float S) { return S > Cut.X ? 0 : S > Cut.Y ? 1 : S > Cut.Z ? 2 : 3; };
    const int32 Nearer = Level(ScreenSize / 1.06f), Farther = Level(ScreenSize);
    Lod = ForcedLod >= 0 ? ForcedLod : Farther > Lod ? Farther : FMath::Min(Lod, Nearer);

    if (bPainted)                                   // 毛束の段は体の段と同じ番号。最遠景の体は毛の厚みまで膨らんでいるので毛束は要らない
    {
        GetMesh()->SetForcedLOD(Lod + 1);
        Tufts->SetVisibility(Lod < 3 && FurMode != 0);
        Tufts->SetForcedLOD(FMath::Min(Lod, 2) + 1);
        return;
    }

    const int32 Mode = FurMode >= 0 ? FurMode : Lod == 0 ? 1 : Lod < 3 ? 2 : 0;
    // LOD0 の手前側 25% の帯で、ストランドの下にカードが網点で現れる。境目を越えたら
    // ストランドを 0.3 秒かけて 5 段で細くして消す（HairLengthScale は Metal で毛が壊れるので使わない）
    const bool bAuto = FurMode < 0 && ForcedLod < 0;
    const float Band = bAuto && Lod == 0 ? FMath::Clamp((Cut.X * 1.25f - ScreenSize) / (Cut.X * .2f), 0.f, 1.f) : 0;
    const float CardAlpha = Mode == 2 ? 1 : Band;
    const bool bWant = Mode == 1 && Set->Groom, bCardsOn = Set->Cards && CardAlpha > 0;
    Thick = bWant ? 1 : bAuto ? FMath::Max(0.f, Thick - Dt / .3f) : 0;
    const int32 Step = FMath::CeilToInt(Thick * 5);
    const bool bGroomOn = Step > 0;

    GetMesh()->SetForcedLOD(Lod + 1);
    Cards->SetVisibility(bCardsOn);
    if (bCardsOn)
    {
        Cards->SetForcedLOD(FMath::Clamp(Lod, 1, 2));
        Cards->SetCustomPrimitiveDataFloat(0, 1 - CardAlpha);
    }
    if (bGroomOn != bStrands) { bStrands = bGroomOn; Groom->SetVisibility(bGroomOn); }
    if (bGroomOn && Step != ThickStep)
    {
        ThickStep = Step;
        Groom->SetHairWidth(Set->Groom->GetHairGroupsPlatformData()[0].Strands.BulkData.Header.MaxRadius * 2 * Step / 5.f);
    }
}
