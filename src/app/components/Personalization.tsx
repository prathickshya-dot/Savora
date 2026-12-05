"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Leaf, LoaderCircle, Sparkles } from "lucide-react";
import { DEFAULT_PREFERENCES, UserPreferences } from "@/lib/preferences";

type Props = {
  initial: UserPreferences;
  currentBudget: number;
  editing: boolean;
  saving: boolean;
  error: string;
  onDraft: (preferences: UserPreferences) => void;
  onSave: (preferences: UserPreferences, budget: number | null) => void;
  onSkip: () => void;
  onCancel?: () => void;
};

const goals = ["Reduce food waste", "Save money on groceries", "Discover new recipes", "Eat healthier", "Manage my weight", "Save cooking time", "Organize my kitchen", "Plan meals for my family", "Learn how to cook", "Manage hostel or independent living", "Shop more efficiently"];
const householdTypes = ["Just myself", "My partner", "My family", "Hostel or roommates", "Other"];
const lifestyles = ["Student", "Working professional", "Homemaker", "Independent living", "Family household", "Prefer not to specify"];
const eatingStyles = ["Vegetarian", "Vegan", "Eggetarian", "Non-vegetarian", "Pescatarian", "Jain", "No specific preference"];
const restrictions = ["Gluten-free", "Dairy-free", "Low spice", "Custom"];
const cuisines = ["Tamil Nadu", "Kerala", "Andhra", "Karnataka", "North Indian", "Punjabi", "Chinese", "Japanese", "Korean", "Italian", "Mexican", "Mediterranean", "Middle Eastern", "International", "No preference"];
const allergyOptions = ["Peanuts", "Tree nuts", "Milk", "Eggs", "Wheat", "Soy", "Fish", "Shellfish", "Sesame", "No known allergies", "Prefer not to answer"];
const wellnessGoals = ["Maintain my current weight", "Manage weight through balanced eating", "Lose weight", "Gain weight", "Improve meal consistency", "Eat a greater variety of foods", "No specific goal"];
const budgetChoices = ["Below ₹2,000", "₹2,000 to ₹5,000", "₹5,000 to ₹10,000", "₹10,000 to ₹20,000", "Above ₹20,000", "Custom amount", "Not sure yet"];
const cookingLevels = ["Beginner", "Intermediate", "Experienced"];
const cookingTimes = ["Under 10 minutes", "10 to 20 minutes", "20 to 30 minutes", "30 to 60 minutes", "No specific time limit"];
const equipmentOptions = ["Gas stove", "Induction stove", "Microwave", "Oven", "Air fryer", "Pressure cooker", "Rice cooker", "Electric kettle", "Mixer or blender", "Refrigerator", "Freezer", "Limited kitchen equipment", "Other"];
const shoppingFrequencies = ["Daily", "Every few days", "Weekly", "Every two weeks", "Monthly", "Whenever needed"];
const storageOptions = ["Fridge", "Freezer", "Pantry", "Room-temperature storage", "Limited storage facilities"];
const reminderOptions = ["Grocery expiry reminders", "Planned meal reminders", "Shopping reminders", "Budget alerts", "Restocking reminders", "Food waste reminders"];
const stepNames = ["Your goals", "Your household", "Food preferences", "Allergies", "Wellness", "Monthly budget", "Cooking", "Shopping & reminders", "Your kitchen. Your way."];

export default function Personalization({ initial, currentBudget, editing, saving, error, onDraft, onSave, onSkip, onCancel }: Props) {
  const [values, setValues] = useState<UserPreferences>({ ...DEFAULT_PREFERENCES, ...initial });
  const [step, setStep] = useState(editing ? 0 : initial.onboardingStep);
  const [allergyText, setAllergyText] = useState(values.otherAllergies);
  const [budgetAmount, setBudgetAmount] = useState(initial.budgetAmount || (currentBudget ? String(currentBudget) : ""));
  const [applyBudget, setApplyBudget] = useState(false);
  const [validation, setValidation] = useState("");
  const activeSteps = useMemo(() => values.goals.some(goal => goal === "Eat healthier" || goal === "Manage my weight")
    ? stepNames : stepNames.filter(name => name !== "Wellness"), [values.goals]);
  const onDraftRef = useRef(onDraft);
  useEffect(() => {
    onDraftRef.current = onDraft;
  }, [onDraft]);
  useEffect(() => {
    if (!editing) onDraftRef.current({ ...values, onboardingStatus: "not_started", onboardingStep: step, otherAllergies: allergyText.trim().slice(0, 300) });
  }, [allergyText, editing, step, values]);
  const screenName = activeSteps[step] ?? activeSteps[0];
  const progress = ((step + 1) / activeSteps.length) * 100;
  const update = (patch: Partial<UserPreferences>) => setValues(current => ({ ...current, ...patch }));
  const toggle = (field: "goals" | "dietaryRestrictions" | "cuisines" | "allergies" | "equipment" | "storageHabits" | "reminderPreferences", item: string) => {
    setValues(current => {
      const currentItems = current[field];
      if (field === "allergies" && item === "No known allergies") {
        return { ...current, allergies: currentItems.includes(item) ? [] : [item], otherAllergies: "" };
      }
      if (field === "allergies" && item === "Prefer not to answer") {
        return { ...current, allergies: currentItems.includes(item) ? [] : [item], otherAllergies: "" };
      }
      const filtered = field === "allergies" ? currentItems.filter(value => value !== "No known allergies" && value !== "Prefer not to answer") : currentItems;
      return { ...current, [field]: filtered.includes(item) ? filtered.filter(value => value !== item) : [...filtered, item] };
    });
  };
  const next = () => {
    if (screenName === "Your household" && (!values.householdType || (values.householdType === "Other" && !values.householdOther.trim()) || !Number.isInteger(values.householdSize) || values.householdSize < 1 || values.householdSize > 12)) {
      setValidation("Choose who you usually cook for and enter a household size from 1 to 12.");
      return;
    }
    if (screenName === "Monthly budget" && values.monthlyBudgetChoice && values.monthlyBudgetChoice !== "Not sure yet" && !budgetAmount) {
      setValidation("Enter an exact monthly amount before applying a budget range.");
      return;
    }
    setValidation("");
    setStep(value => Math.min(activeSteps.length - 1, value + 1));
  };
  const skipCurrentQuestion = () => {
    setValidation("");
    if (screenName === "Monthly budget") {
      setBudgetAmount("");
      update({ monthlyBudgetChoice: "", budgetAmount: "" });
    }
    setStep(value => Math.min(activeSteps.length - 1, value + 1));
  };
  const finish = () => {
    if (values.monthlyBudgetChoice && values.monthlyBudgetChoice !== "Not sure yet" && budgetAmount && (!Number.isFinite(Number(budgetAmount)) || Number(budgetAmount) < 0)) {
      setValidation("Enter a valid non-negative budget amount.");
      return;
    }
    const finishedAt = new Date().toISOString();
    onSave({
      ...values,
      budgetAmount,
      onboardingStatus: "completed",
      onboardingVersion: 1,
      onboardingStep: activeSteps.length,
      completedAt: finishedAt,
      updatedAt: finishedAt,
      otherAllergies: values.allergies.includes("No known allergies") || values.allergies.includes("Prefer not to answer") ? "" : allergyText.trim().slice(0, 300),
    }, applyBudget && budgetAmount ? Number(budgetAmount) : null);
  };
  const display = (label: string, value: string | string[], stepName: string) => {
    const valuesToShow = Array.isArray(value) ? value.filter(Boolean) : value ? [value] : [];
    return <div className="preference-summary-row" key={label}><b>{label}</b><span>{valuesToShow.length ? valuesToShow.join(", ") : "Not provided"}</span><button type="button" className="preference-row-edit" onClick={() => {setValidation("");const target = activeSteps.indexOf(stepName);setStep(target < 0 ? 0 : target);}}>Edit</button></div>;
  };
  const choiceCards = (items: string[], selected: string[], onClick: (item: string) => void, multi = true) => <div className="preference-options" data-selection={multi ? "multiple" : "single"}>{items.map(item => <button type="button" className={`preference-choice ${selected.includes(item) ? "selected" : ""}`} aria-pressed={selected.includes(item)} key={item} onClick={() => onClick(item)}>{selected.includes(item) && <Check size={16}/>}<span>{item}</span></button>)}</div>;

  return <main className="personalization-page">
    <header className="personalization-header"><div className="personalization-brand"><span className="logo"><span>S</span></span><b>SAVORA</b></div>{editing ? <button className="text-action" type="button" onClick={onCancel}>Close preferences</button> : <button className="text-action" type="button" onClick={onSkip}>Skip onboarding</button>}</header>
    {!editing && <section className="personalization-welcome"><div className="personalization-mark"><Leaf size={22}/></div><p className="eyebrow">A LITTLE ABOUT YOUR KITCHEN</p><h1>Make Savora Yours</h1><p>Tell us what matters to you. You can change these choices any time, and every answer is optional.</p></section>}
    <section className="personalization-card" aria-labelledby="preference-step-title">
      <div className="preference-progress"><span style={{ width: `${progress}%` }}/></div>
      <div className="preference-step-meta"><span>{screenName === stepNames[stepNames.length - 1] ? "REVIEW" : `STEP ${step + 1} OF ${activeSteps.length}`}</span><span>{Math.round(progress)}%</span></div>
      <h2 id="preference-step-title">{screenName}</h2>
      {screenName === "Your goals" && <><p className="preference-prompt">What brings you to Savora?</p>{choiceCards(goals, values.goals, item => toggle("goals", item))}</>}
      {screenName === "Your household" && <><p className="preference-prompt">Who do you usually cook for?</p>{choiceCards(householdTypes, [values.householdType], item => update({ householdType: item, householdSize: item === "Just myself" ? 1 : values.householdSize, householdOther: item === "Other" ? values.householdOther : "" }), false)}{values.householdType === "Other" && <label className="preference-input-label">Tell us who you usually cook for<input maxLength={80} value={values.householdOther} onChange={event => update({ householdOther: event.target.value })}/></label>}<div className="preference-fields"><label>Household size<input type="number" min="1" max="12" value={values.householdSize} onChange={event => update({ householdSize: Number(event.target.value) })}/></label><label>Lifestyle<select value={values.lifestyle} onChange={event => update({ lifestyle: event.target.value })}><option value="">Optional</option>{lifestyles.map(item => <option key={item}>{item}</option>)}</select></label></div></>}
      {screenName === "Food preferences" && <><p className="preference-prompt">Choose a primary eating style</p>{choiceCards(eatingStyles, [values.eatingStyle], item => update({ eatingStyle: item }), false)}<p className="preference-prompt">Additional restrictions</p>{choiceCards(restrictions, values.dietaryRestrictions, item => toggle("dietaryRestrictions", item))}{values.dietaryRestrictions.includes("Custom") && <label className="preference-input-label">Custom dietary preference<input value={values.dietaryRestrictions.find(item => !restrictions.includes(item)) ?? ""} onChange={event => update({ dietaryRestrictions: [...values.dietaryRestrictions.filter(item => restrictions.includes(item)), event.target.value.slice(0, 80)] })}/></label>}<label className="preference-input-label">Other dietary preferences (optional)<input value={values.otherDietaryPreferences} maxLength={500} onChange={event => update({ otherDietaryPreferences: event.target.value })} placeholder="Any existing preference notes or details"/></label><p className="preference-prompt">Favourite cuisines</p>{choiceCards(cuisines, values.cuisines, item => toggle("cuisines", item))}<label className="preference-input-label">Ingredients you dislike or prefer to avoid<input value={values.dislikedIngredients} maxLength={500} onChange={event => update({ dislikedIngredients: event.target.value })} placeholder="Optional; kept separate from allergies"/></label></>}
      {screenName === "Allergies" && <><p className="preference-prompt">Are there foods or ingredients you need to avoid? This is optional and is not medical advice.</p>{choiceCards(allergyOptions, values.allergies, item => toggle("allergies", item))}<label className="preference-input-label">Other allergens<input value={allergyText} disabled={values.allergies.includes("No known allergies") || values.allergies.includes("Prefer not to answer")} maxLength={300} onChange={event => setAllergyText(event.target.value)} placeholder="List any other allergens, separated by commas"/></label><p className="preference-disclaimer">Declared allergies are used as exclusions where supported. Recipe data can be incomplete, and cross-contact cannot be ruled out.</p></>}
      {screenName === "Wellness" && <><p className="preference-prompt">What would you like to focus on? This is optional.</p>{choiceCards(wellnessGoals, [values.wellnessGoal], item => update({ wellnessGoal: item }), false)}<p className="preference-disclaimer">Savora does not diagnose, prescribe restrictive diets, or calculate calorie deficits.</p></>}
      {screenName === "Monthly budget" && <><p className="preference-prompt">What is your approximate monthly grocery budget?</p>{choiceCards(budgetChoices, [values.monthlyBudgetChoice], item => update({ monthlyBudgetChoice: item }), false)}{values.monthlyBudgetChoice && values.monthlyBudgetChoice !== "Not sure yet" && <><label className="preference-input-label">Exact monthly amount in {values.currency}<input type="number" min="0" step="1" value={budgetAmount} onChange={event => {setBudgetAmount(event.target.value);update({ budgetAmount: event.target.value });}} placeholder="Enter an amount to use in calculations"/></label>{currentBudget > 0 && <label className="preference-confirm"><input type="checkbox" checked={applyBudget} onChange={event => setApplyBudget(event.target.checked)}/> Update my existing grocery budget from {currentBudget}? It will not change unless I confirm.</label>}{currentBudget <= 0 && <label className="preference-confirm"><input type="checkbox" checked={applyBudget} onChange={event => setApplyBudget(event.target.checked)}/> Apply this exact amount to my grocery budget.</label>}</>}</>}
      {screenName === "Cooking" && <><p className="preference-prompt">How experienced are you at cooking?</p>{choiceCards(cookingLevels, [values.cookingLevel], item => update({ cookingLevel: item }), false)}<p className="preference-prompt">How much time do you usually have?</p>{choiceCards(cookingTimes, [values.cookingTime], item => update({ cookingTime: item }), false)}<p className="preference-prompt">What equipment is available to you?</p>{choiceCards(equipmentOptions, values.equipment, item => toggle("equipment", item))}</>}
      {screenName === "Shopping & reminders" && <><p className="preference-prompt">How often do you shop?</p>{choiceCards(shoppingFrequencies, [values.shoppingFrequency], item => update({ shoppingFrequency: item }), false)}<p className="preference-prompt">Where do you store groceries?</p>{choiceCards(storageOptions, values.storageHabits, item => toggle("storageHabits", item))}<p className="preference-prompt">Reminder preferences (delivery is not enabled)</p>{choiceCards(reminderOptions, values.reminderPreferences, item => toggle("reminderPreferences", item))}<p className="preference-disclaimer">In-app reminder delivery and web push are not configured. Saving these selections does not enable notifications or request browser permission.</p><div className="preference-fields"><label>Appearance<select value={values.appearance} onChange={event => update({ appearance: event.target.value as UserPreferences["appearance"] })}><option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label>Language<select value="en" disabled><option value="en">English</option></select><small>Tamil translation is not available yet.</small></label><label>Currency<select value={values.currency} onChange={event => update({ currency: event.target.value })}>{["INR", "USD", "EUR", "GBP", "CAD", "AUD"].map(item => <option key={item}>{item}</option>)}</select></label><label>Measurements<select value="metric" disabled><option value="metric">Metric</option></select></label></div></>}
      {screenName === "Your kitchen. Your way." && <><p className="preference-prompt">Review your choices. Only the preferences you selected will be saved.</p><div className="preference-summary">
        {display("Goals", values.goals, "Your goals")}{display("Household", values.householdType ? `${values.householdType === "Other" ? values.householdOther : values.householdType} · ${values.householdSize} ${values.householdSize === 1 ? "person" : "people"}${values.lifestyle ? ` · ${values.lifestyle}` : ""}` : "Not provided", "Your household")}{display("Food", [values.eatingStyle, ...values.dietaryRestrictions.filter(item => item !== "Custom"), values.otherDietaryPreferences, values.dislikedIngredients ? `Avoid: ${values.dislikedIngredients}` : ""].filter(Boolean), "Food preferences")}{display("Allergies", values.allergies.includes("No known allergies") ? "No known allergies (self-reported)" : values.allergies.includes("Prefer not to answer") ? "Prefer not to answer" : [...values.allergies, values.otherAllergies].filter(Boolean), "Allergies")}{display("Cuisines", values.cuisines, "Food preferences")}{display("Wellness", values.wellnessGoal, "Wellness")}{display("Budget", values.monthlyBudgetChoice ? `${values.monthlyBudgetChoice}${budgetAmount ? ` · ${values.currency} ${budgetAmount}` : ""}` : "Not provided", "Monthly budget")}{display("Cooking", [values.cookingLevel, values.cookingTime], "Cooking")}{display("Equipment", values.equipment, "Cooking")}{display("Shopping and storage", [values.shoppingFrequency, ...values.storageHabits], "Shopping & reminders")}{display("Reminders", values.reminderPreferences, "Shopping & reminders")}{display("Appearance and units", [values.appearance, values.currency, "Metric", "English"], "Shopping & reminders")}
      </div></>}
      {(validation || error) && <p className="preference-error" role="alert">{validation || error}</p>}
      <footer className="preference-actions">
        {step > 0 ? <button className="secondary-button" type="button" onClick={() => { setValidation(""); setStep(value => value - 1); }}><ArrowLeft size={16}/> Back</button> : <span/>}
        {step < activeSteps.length - 1 ? <><button className="text-action" type="button" onClick={skipCurrentQuestion}>Skip this question</button><button className="save-button" type="button" onClick={next}>Continue <ArrowRight size={16}/></button></> : <button className="save-button" type="button" disabled={saving} onClick={finish}>{saving ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>} {editing ? "Save preferences" : "Save and Get Started"}</button>}
      </footer>
    </section>
  </main>;
}
