'''
This module contains the function that will be used for the radiometric validation.

This module includes the following:
    calculateFlatField
    calculateDynamicBias
    plotContinuousZoom
    plotContinuousZoom_geo
    showFlatField
    poorMansFlat
    
Created On: Long Ago
Created By: Paul Corlies

Last Edited On: April 25th, 2019
Last Edited By: Paul Corlies

Updates:
    
    -April 25th, 2019 - included some additional comments to the code
    
    -April 26th, 2020 - updated file names for cont_fnum files
'''

import numpy as np
from PIL import Image
import os
from calgorithms.general import *

datapath  = os.getenv('CALDATAPATH')
  
def calculateFlatField(data,filt=0,zoom=0,size='full',calc_coeffs=False,inds=(0,1),units='eph',use_vfnum=False):
    '''
    This function will calculate the flat field for a given filter and zoom. It
    uses a routine that is dependent on how the data is collected during the 
    423TAMB tests.  It uses a combination of 3 exposure times and 2 flux levels
    to derive the flat field.
    
    This function can also calculate the radiometric coefficients (e-/ph) for the
    provided filter and zoom.  For now, FM data is used to estimate the focal
    length as a function of motor counts, and JPL provided data is used to
    determine the throughput as a function of focal length.  Labsphere provided
    spectral curves are used for the flux integration.
    
    Inputs:
        
        data - data parser product.  Data for the photon transfer is collected
        under prefix 423TAMB.  Provide part numbers accordingly.  Image data
        must be loaded.
        
        filt - filter number to be used.  Can be 0-7.  Defaults to 0.
        
        zoom - zoom position in *motor counts*.  This can be found in the 'mc2'
        key of the .png headers. Defaults to 0.
        
        
        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
        calc_coeffs - flag to calculate radiometric coefficients.  If True, the
        function looks for measured filter profiles to use for the calculation.
        If none exsits, vendor data is used.
        
        inds - indices of which flux frames to use for calculating the average
        DNpsersec.  For the full flat dataset, there are only two non-zero integration
        times, so this input MUST be (0,1).  For the continuous zoom data, three
        non-zero integration times were used.  The combination (0,2) appears to
        return the best flats for this dataset.
        
        units - either 'eph' or 'specenergy'.  Determine the units of the output
        radiometric coefficient, either in 'e-/ph' or 'W/m^2/sr/nm'.
        
        use_vfnum - flag to use either the vendor derived fnum for the continuous
        zoom fnum.  This resulted from the analysis attempting to understand the 
        outlier of the 100mm radiometric dataset.  Since using the geometric
        dataset, the derived fnum curve now more closely matches the vendor.
                
    Outputs:
        
        flat - 1200 x 1648 array for the derived normalized flat field
        
        coeffs - the derived radiometric coefficients in units of [e-/ph] or 
        [W/m^2/nm/sr] depending on the units input
        
    '''
    from scipy.interpolate import interp1d
    import warnings
    warnings.filterwarnings("ignore")
    
    #First let's find the fluxes for a given filter and camera
    #Solar flat had dark frames at flux=0 we should not use here (they are below)
    flat_ind = np.where((data['filter']==filt)&(data['zoom']==zoom)&(data['flux']!=0))
    unique_fluxes = np.unique(data['flux'][flat_ind]) #Should be two fluxes
    
    #This was needed for the EQM data, but good to remove any NaN fluxes
    unique_fluxes = np.delete(unique_fluxes,np.where(np.isnan(unique_fluxes)))
    
    #If solar filter, correct for the dark current and simply divide by 
    #integration time to measure DNpersec
    if filt==7:
    
        #List to store results
        DNpersec = []
    
        #Calculate dark bias
        bias_ind = np.where((data['flux']==0)&(data['exposure']==0))[0]
        bias = np.average(data['image'][bias_ind],axis=0)
    
        #Calculate the bias correct dark frame
        dark_ind = np.where((data['flux']==0)&(data['exposure']!=0))[0]
        dark = np.average(data['image'][dark_ind],axis=0)-bias
    
        #Skip the first flux, its the dark data
        for flux in np.unique(data['flux'])[1:]:
    
            #Calculate dark bias
            bias_ind = np.where((data['flux']==flux)&(data['exposure']==0))[0]
            bias = np.average(data['image'][bias_ind],axis=0) 
    
            #Calculate measured DN, only one exposure time per flux
            flux_ind = np.where((data['flux']==flux)&(data['exposure']!=0))[0]
            DN = np.average(data['image'][flux_ind],axis=0)-bias
    
            #Finally, correct dark and divide by exposure time to get DNpersec
            DNpersec.append(1e3*(DN-dark)/data['exposure'][flux_ind[0]]) #ms^-1 -> s-1
    
        DNpersec = np.asarray(DNpersec)            
    
    else:
    
        #List to store results
        DNpersec = []
    
        #Loop through and for each flux and determine the DN/S
        for flux in unique_fluxes:        
    
            #Find the flux frames
            flux_ind = np.where((data['filter']==filt)&(data['flux']==flux)&(data['zoom']==zoom)&
                                (data['autoexposure']=='0')&(data['exposure']!=0))[0]
    
            #And the bias                    
            bias_ind = np.where((data['filter']==filt)&(data['flux']==flux)&(data['zoom']==zoom)&
                                (data['autoexposure']=='0')&(data['exposure']==0))[0]
    
            #Average the bias frames to a master bias
            bias = np.average(data['image'][bias_ind],axis=0)
    
            #For the selected flux, determine the unique integration times
            unique_exps = np.unique(data['exposure'][flux_ind])
    
            #List to store DN values (i.e. selected data frames)
            DN = []
    
            #Now loop through each exposure time, find and average the data, and
            #save the average frame to the DN array
            for exp in unique_exps:
                #Find the frames that match in flux and exposure time
                ind = np.where((data['filter']==filt)&(data['flux']==flux)&(data['zoom']==zoom)&
                                    (data['autoexposure']=='0')&(data['exposure']==exp))[0]
    
                DN.append(np.average(data['image'][ind],axis=0)-bias) #Average frame
    
            #DN/s is determined from the average frames and exposure times
            #User provided indices allow for the selection of which exposure
            #frames to use to calculate the DN/s. For 423TAMBR/L02 there are
            #only two non-zero exposures.  For 423TAMBR/L07-8 there are three  
            DNpersec.append((DN[inds[1]]-DN[inds[0]])/(unique_exps[inds[1]]*1e-3-unique_exps[inds[0]]*1e-3))
    
        DNpersec = np.asarray(DNpersec) #Array conversion for ease of use
    
    #Create color pixel maps
    r_img,g_img,b_img = create_pixel_maps('BGGR')    
    
    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1))
    r_avg_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1))
    g_avg_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1))
    b_avg_ind = np.where((b_img==1)&(central==1))
    
    #Determine the frame average DN/s for each color by averaging of the 
    #pixels in the user defined region for each DN/s frame
    red_DNpersec_avg = np.average(DNpersec[:,r_avg_ind[0],r_avg_ind[1]],axis=1)
    green_DNpersec_avg = np.average(DNpersec[:,g_avg_ind[0],g_avg_ind[1]],axis=1)
    blue_DNpersec_avg = np.average(DNpersec[:,b_avg_ind[0],b_avg_ind[1]],axis=1)
    
    #Determine the frame error DN/s for each color by the standard deviation of the 
    #pixels in the user defined region for each DN/s frame
    red_DNpersec_err = np.std(DNpersec[:,r_avg_ind[0],r_avg_ind[1]],axis=1)
    green_DNpersec_err = np.std(DNpersec[:,g_avg_ind[0],g_avg_ind[1]],axis=1)
    blue_DNpersec_err = np.std(DNpersec[:,b_avg_ind[0],b_avg_ind[1]],axis=1)
    
    
    #Now calculate the flat field from the derived average DN/s values
    flat = np.zeros((1200,1648))
    flat[r_ind] = (red_DNpersec_avg[0]-red_DNpersec_avg[1])/\
                (DNpersec[0,r_ind[0],r_ind[1]]-DNpersec[1,r_ind[0],r_ind[1]])
    
    flat[g_ind] = (green_DNpersec_avg[0]-green_DNpersec_avg[1])/\
                (DNpersec[0,g_ind[0],g_ind[1]]-DNpersec[1,g_ind[0],g_ind[1]])
    
    flat[b_ind] = (blue_DNpersec_avg[0]-blue_DNpersec_avg[1])/\
                (DNpersec[0,b_ind[0],b_ind[1]]-DNpersec[1,b_ind[0],b_ind[1]])
    
    
    #Now solve for the radiometric coefficients, if desired
    if calc_coeffs:
    
        '''N.B. All files are in SI units'''
    
        #Constants
        c = 2.99792458e8 #m/s
        h = 6.62606957e-34 #m^2*kg/s

        '''         
        For some reason the 1098nm frames of the R0 filter were saturated. We include
        a simple flag to catch this problem.       
        '''
    
        #Check if a measured filter profile exists
        #If it does, the measured spectral response is used
        filter_file = 'profiles/'+data['camera'][0]+str(filt)+'_trans.csv'
        if os.path.exists(os.path.join(datapath,filter_file)):
            if 'R0' in filter_file:
                profile = np.loadtxt(os.path.join(datapath,filter_file),delimiter=',')[:-1,:] #[m,R,G,B]
            else:
                profile = np.loadtxt(os.path.join(datapath,filter_file),delimiter=',') #[m,R,G,B]
            red_resp = interp1d(profile[:,0],profile[:,1],bounds_error=False,fill_value=0)
            red_err = interp1d(profile[:,0],profile[:,2],bounds_error=False,fill_value=0)
            green_resp = interp1d(profile[:,0],profile[:,3],bounds_error=False,fill_value=0)
            green_err = interp1d(profile[:,0],profile[:,4],bounds_error=False,fill_value=0)
            blue_resp = interp1d(profile[:,0],profile[:,5],bounds_error=False,fill_value=0)
            blue_err = interp1d(profile[:,0],profile[:,6],bounds_error=False,fill_value=0)
    
            #If units are in spectral energy, we need to calculate the average spectral width
            if units=='specenergy':
                #First find the color dependent width/error
                red_width = np.trapz(profile[:,1],profile[:,0])
                red_width_err = np.trapz(profile[:,2],profile[:,0])
                green_width = np.trapz(profile[:,3],profile[:,0])
                green_width_err = np.trapz(profile[:,4],profile[:,0])
                blue_width = np.trapz(profile[:,5],profile[:,0])
                blue_width_err = np.trapz(profile[:,6],profile[:,0])                  
    
        #If there is no measured filter spectral response, use vendor provided data
        else:
            red = np.loadtxt(os.path.join(datapath,'Red_Gen1.csv'),delimiter=',') #[m,e-/ph]
            red_interp = interp1d(red[:,0],red[:,1],bounds_error=False,fill_value=0)
            green = np.loadtxt(os.path.join(datapath,'Green_Gen1.csv'),delimiter=',')
            green_interp = interp1d(green[:,0],green[:,1],bounds_error=False,fill_value=0)#[m,e-/ph]
            blue = np.loadtxt(os.path.join(datapath,'Blue_Gen1.csv'),delimiter=',')
            blue_interp = interp1d(blue[:,0],blue[:,1],bounds_error=False,fill_value=0)#[m,e-/ph]
    
            #Load the transmission curve of the selected filter
            #Vendor data is compiled from Wiki spreadsheets
            filter_names = ['L0','L6','L5','L4','L3','L2','L1','L7','R0','R1','R2','R3','R4','R5','R6','R7']
            filt_str = data['camera'][0]+str(filt)
            if filt_str not in filter_names: print('Please enter a valid filter.')
            filt_ind = filter_names.index(filt_str)+1 #+1 because the first column is wavelength
            filters = np.loadtxt(os.path.join(datapath,'Filter_Profiles.csv'),delimiter=',') #[m,-,-,...] filter transmission profiles
            filter_interp = interp1d(filters[:,0],filters[:,filt_ind],bounds_error=False,fill_value=0)
            
            '''
            #Calculate the optical transmission from MSSS provided data
            #For now we simply use the closest measured zoom. Interpolation would be better
            #We opt not to use this, since this data might have f# depedence folded in
            trans_all = np.loadtxt(os.path.join(datapath,'transmission_vs_zoom_cleaned.csv'),delimiter=',') #[m,-,-,...] optical transmission profiles
            trans_zooms = trans_all[0,1:] #First row is zoom positions (in mm) from MSSS
            trans_ind = np.abs(trans_zooms-100).argmin() #Determine closest zoom position
            trans_interp = interp1d(trans_all[1:,0],trans_all[1:,trans_ind+1],bounds_error=False,fill_value=0)
            '''
            
            #Determine the normalization factors from the convolved response of the QE and filter/optical transmission
            lams = np.linspace(200,1200,1001,endpoint=False)*1e-9
            red_norm = np.max(filter_interp(lams)*red_interp(lams))
            green_norm = np.max(filter_interp(lams)*green_interp(lams))
            blue_norm = np.max(filter_interp(lams)*blue_interp(lams))
    
            red_resp = lambda wave: filter_interp(wave)*red_interp(wave)/red_norm
            green_resp = lambda wave: filter_interp(wave)*green_interp(wave)/green_norm
            blue_resp = lambda wave: filter_interp(wave)*blue_interp(wave)/blue_norm
    
            #For the vendor data we assume zero error in the provided profiles
            red_err = lambda wave: 0
            green_err = lambda wave: 0
            blue_err = lambda wave: 0
    
            #If units are in spectral energy, we need to calculate the average spectral width
            if units=='specenergy':
                #We use a constant color dependence for vendor data
                red_width = np.trapz(filters[:,filt_ind]/np.max(filters[:,filt_ind]),filters[:,0])
                green_width = np.trapz(filters[:,filt_ind]/np.max(filters[:,filt_ind]),filters[:,0])
                blue_width = np.trapz(filters[:,filt_ind]/np.max(filters[:,filt_ind]),filters[:,0])
                red_width_err = 0
                green_width_err = 0
                blue_width_err = 0  
    
        #Load the integrating sphere spectral response
        if filt==7:
            sphere_curve = np.loadtxt(os.path.join(datapath,'Cornell_Labsphere_79.7.csv'),delimiter=',') #[m,W/m^2*sr*m]
            int_ind = np.where(sphere_curve[:,0]>=1e-6)[0]
        else:
            sphere_curve = np.loadtxt(os.path.join(datapath,'Cornell_Labsphere_6.16.csv'),delimiter=',') #[m,W/m^2*sr*m]
            int_ind = np.where(sphere_curve[:,0]>=1e-6)[0]
    
        #First integrate the unnormalized curve to find the total flux
        sphere_interp = interp1d(sphere_curve[:,0],sphere_curve[:,1],bounds_error=False,fill_value=0)
        sphere_err = interp1d(sphere_curve[:,0],sphere_curve[:,2],bounds_error=False,fill_value=0)
        sphere_flux = np.trapz(sphere_curve[int_ind,1],sphere_curve[int_ind,0]) #[W/m^2*sr]
        sphere_flux_err = np.trapz(sphere_curve[int_ind,2],sphere_curve[int_ind,0])
    
        '''
        #Old code that uses the JPL provided curves
        #Determine the focal length from the provided zoom position in motor counts
        #The linear fit between motor counts and focal length was derived from
        #FM focal data collected at MSSS.  The error in the EFL is derived from
        #the errors in fitting the counts->EFL line.
        if zoom<1700:
            zoom_mm = 26.9
            zoom_mm_err = np.sqrt((1700*9.14553875e-6)**2+(6.01878113e-2)**2)
        else:
            zoom_mm = zoom*0.01050524+9.02521884
            zoom_mm_err = np.sqrt((zoom*9.14553875e-6)**2+(6.01878113e-2)**2)
              
        fnum_vs_zoom = np.loadtxt(os.path.join(datapath,'fnum_vs_zoom.csv'),delimiter=',')
        p = np.polyfit(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],2)
        fnum = np.polyval(p,zoom_mm)
        fnum_err = abs(np.polyval(p,zoom_mm+zoom_mm_err)-np.polyval(p,zoom_mm-zoom_mm_err))
        etendue = np.pi*(7.4e-6)**2/(4*fnum**2)
        etendue_err = 2*fnum_err/fnum*etendue
        gain = 15.9 #Measured from FM & V&V
        gain_err = .1 #Measured from FM & V&V  
        '''
    
        #Derive the camera specific parameters
        if data['camera'][0]=='L':
            #First the throughoput determined from the variable f# of the
            #continuous zoom tests or vendor provided values.
            if zoom==8652 and use_vfnum:
                fnum = 8.9 ; fnum_err = 0
            elif zoom==5196 and use_vfnum:
                fnum = 7.6 ; fnum_err = 0
            elif zoom==2448 and use_vfnum:
                fnum = 6.7 ; fnum_err = 0
            else: 
                fnum_vs_counts = np.loadtxt(os.path.join(datapath,'L_fnum_vs_counts.csv'),delimiter=',')
                fnum = fnum_vs_counts[np.abs(fnum_vs_counts[:,0]-zoom).argmin(),1]
                fnum_err = fnum_vs_counts[np.abs(fnum_vs_counts[:,0]-zoom).argmin(),2]
            etendue = np.pi*(7.4e-6)**2/(4*fnum**2)
            etendue_err = 2*fnum_err/fnum*etendue
    
            #Now the gain derived from the photon transfer
            gain = 15.8
            gain_err = .06
    
        else:
            #First the throughoput determined from the variable f# of the
            #continuous zoom tests or vendor provided values.
            if zoom==8652 and use_vfnum:
                fnum = 8.9 ; fnum_err = 0
            elif zoom==5196 and use_vfnum:
                fnum = 7.6 ; fnum_err = 0
            elif zoom==2448 and use_vfnum:
                fnum = 6.7 ; fnum_err = 0
            else: 
                fnum_vs_counts = np.loadtxt(os.path.join(datapath,'R_fnum_vs_counts.csv'),delimiter=',')
                fnum = fnum_vs_counts[np.abs(fnum_vs_counts[:,0]-zoom).argmin(),1]
                fnum_err = fnum_vs_counts[np.abs(fnum_vs_counts[:,0]-zoom).argmin(),2]
            etendue = np.pi*(7.4e-6)**2/(4*fnum**2)
            etendue_err = np.pi*(7.4e-6)**2/4*(2*1/fnum**3)*fnum_err
    
            #Now the gain derived from the photon transfer
            gain = 15.8
            gain_err = .07
    
        def integrand(lam,color,units):
    
            if units=='eph':
                if color=='red':
                    return sphere_interp(lam)*red_resp(lam)*lam
                elif color=='green':
                    return sphere_interp(lam)*green_resp(lam)*lam
                else:
                    return sphere_interp(lam)*blue_resp(lam)*lam
    
            if units=='specenergy':
                if color=='red':
                    return sphere_interp(lam)*red_resp(lam)
                elif color=='green':
                    return sphere_interp(lam)*green_resp(lam)
                else:
                    return sphere_interp(lam)*blue_resp(lam)
    
        def integrand_err(lam,color,units):
    
            if units=='eph':
                if color=='red':
                    return (sphere_interp(lam)*red_err(lam)+red_resp(lam)*sphere_err(lam))*lam
                elif color=='green':
                    return (sphere_interp(lam)*green_err(lam)+green_resp(lam)*sphere_err(lam))*lam
                else:
                    return (sphere_interp(lam)*blue_err(lam)+blue_resp(lam)*sphere_err(lam))*lam
    
            if units=='specenergy':
                if color=='red':
                    return (sphere_interp(lam)*red_err(lam)+red_resp(lam)*sphere_err(lam))
                elif color=='green':
                    return (sphere_interp(lam)*green_err(lam)+green_resp(lam)*sphere_err(lam))
                else:
                    return (sphere_interp(lam)*blue_err(lam)+blue_resp(lam)*sphere_err(lam))
                    
                    
        #If window is on, include the wavelength dependent transmission
        if data['camera'][0]=='L':
            trans = np.loadtxt(os.path.join(datapath,'MacBeth_Window_Correction_L.csv'),delimiter=',')
        else:
            trans = np.loadtxt(os.path.join(datapath,'MacBeth_Window_Correction_R.csv'),delimiter=',')
        
        #Get color averages/errors 
        if filt==7 and data['camera'][0]=='L':
            filt_ind = 0 #We use L0 transmission values for the left solar filter
        elif filt==7 and data['camera'][0]=='R':
            filt_ind = 2 #We use R2 transmission values for the right solar filter
        else:
            filt_ind = np.abs(np.arange(7)-filt).argmin()
            
        if data['window'][0]==1:
            wtrans_r = np.average(trans[filt_ind,::3])
            wtrans_r_err = np.std(trans[filt_ind,::3])
            wtrans_g = np.average(trans[filt_ind,1::3])
            wtrans_g_err = np.std(trans[filt_ind,1::3])
            wtrans_b = np.average(trans[filt_ind,2::3])
            wtrans_b_err = np.std(trans[filt_ind,2::3])
        else:
            wtrans_r = 1
            wtrans_r_err = 0
            wtrans_g = 1
            wtrans_g_err = 0
            wtrans_b = 1
            wtrans_b_err = 0    
    
        #For each of the fluxes determine the factor to be weighted against the
        #dervied signal in DN/s.  If units of e-/ph, we calculate the expected
        #signal in e-/ph.  If units of spectrla energy, we calculate the signal
        #in units of W/m^2/sr/nm
        red_gammas = np.zeros(len(unique_fluxes))
        red_gamma_errs = np.zeros(len(unique_fluxes))
        green_gammas = np.zeros(len(unique_fluxes))
        green_gamma_errs = np.zeros(len(unique_fluxes))
        blue_gammas = np.zeros(len(unique_fluxes))
        blue_gamma_errs = np.zeros(len(unique_fluxes))
    
        #Setup vector to perform trapezoidal sum over
        lams = np.linspace(300,1101,801,endpoint=False)*1e-9                                          
        if units=='eph':
    
            for k,flux in enumerate(unique_fluxes):
    
                #Calculate the total # of expected DN/s on the detector
                #This is divided into the measured number of DN/s to get the radiometric coefficient
                red_gammas[k] = etendue/gain*(flux*10)/sphere_flux*1/(h*c)*wtrans_r*np.trapz(integrand(lams,'red','eph'),lams) #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
                green_gammas[k] = etendue/gain*(flux*10)/sphere_flux*1/(h*c)*wtrans_g*np.trapz(integrand(lams,'green','eph'),lams) #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
                blue_gammas[k] = etendue/gain*(flux*10)/sphere_flux*1/(h*c)*wtrans_b*np.trapz(integrand(lams,'blue','eph'),lams) #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
                
                #Now propogate the measured errors through to get the error estimate in the epexted DN/s
                #It's nasty, but correct
                red_gamma_errs[k] = red_gammas[k]*np.sqrt((etendue_err/etendue)**2+(gain_err/gain)**2+(sphere_flux_err/sphere_flux)**2+(wtrans_r_err/wtrans_r)**2+
                                                    (np.trapz(integrand_err(lams,'red','eph'),lams)/np.trapz(integrand(lams,'red','eph'),lams))**2)
                green_gamma_errs[k] = green_gammas[k]*np.sqrt((etendue_err/etendue)**2+(gain_err/gain)**2+(sphere_flux_err/sphere_flux)**2+(wtrans_g_err/wtrans_g)**2+
                                                    (np.trapz(integrand_err(lams,'green','eph'),lams)/np.trapz(integrand(lams,'green','eph'),lams))**2)
                blue_gamma_errs[k] = blue_gammas[k]*np.sqrt((etendue_err/etendue)**2+(gain_err/gain)**2+(sphere_flux_err/sphere_flux)**2+(wtrans_b_err/wtrans_b)**2+
                                                    (np.trapz(integrand_err(lams,'blue','eph'),lams)/np.trapz(integrand(lams,'blue','eph'),lams))**2)
    
    
            #Calculate the final radiometric coefficient
            red_coeff = (red_DNpersec_avg[0]-red_DNpersec_avg[1])/(red_gammas[0]-red_gammas[1])
            green_coeff = (green_DNpersec_avg[0]-green_DNpersec_avg[1])/(green_gammas[0]-green_gammas[1])
            blue_coeff = (blue_DNpersec_avg[0]-blue_DNpersec_avg[1])/(blue_gammas[0]-blue_gammas[1])
    
            #Calculate the final radiometric coefficient error
            #Again nasty, but correct
            red_coeff_err = red_coeff*np.sqrt((red_DNpersec_err[0]**2+red_DNpersec_err[1]**2)/(red_DNpersec_avg[0]-red_DNpersec_avg[1])**2+
                                            (red_gamma_errs[0]**2+red_gamma_errs[1]**2)/(red_gammas[0]-red_gammas[1])**2)
            green_coeff_err = green_coeff*np.sqrt((green_DNpersec_err[0]**2+green_DNpersec_err[1]**2)/(green_DNpersec_avg[0]-green_DNpersec_avg[1])**2+
                                            (green_gamma_errs[0]**2+green_gamma_errs[1]**2)/(green_gammas[0]-green_gammas[1])**2)        
            blue_coeff_err = blue_coeff*np.sqrt((blue_DNpersec_err[0]**2+blue_DNpersec_err[1]**2)/(blue_DNpersec_avg[0]-blue_DNpersec_avg[1])**2+
                                            (blue_gamma_errs[0]**2+blue_gamma_errs[1]**2)/(blue_gammas[0]-blue_gammas[1])**2)
    
    
            coeffs = (red_coeff,green_coeff,blue_coeff)
            coeff_errs = (red_coeff_err,green_coeff_err,blue_coeff_err)
            
            return flat,coeffs,coeff_errs
    
        if units=='specenergy':
    
            for k,flux in enumerate(unique_fluxes):
    
                #Calculate the total # of expected DN/s on the detector
                #This is divided into the measured number of DN/s to get the radiometric coefficient
                red_gammas[k] = (flux*10)/sphere_flux*wtrans_r*np.trapz(integrand(lams,'red','specenergy'),lams)/red_width #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
                green_gammas[k] = (flux*10)/sphere_flux*wtrans_g*np.trapz(integrand(lams,'green','specenergy'),lams)/green_width #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
                blue_gammas[k] = (flux*10)/sphere_flux*wtrans_b*np.trapz(integrand(lams,'blue','specenergy'),lams)/blue_width #flux*10 mW/cm^2 on radiometer -> W/m^2 [SI]
    
                #Now propogate the measured errors through to get the error estimate in the expected DN/s
                #It's nasty, but correct
                red_gamma_errs[k] = red_gammas[k]*np.sqrt((sphere_flux_err/sphere_flux)**2+(red_width_err/red_width)**2+(wtrans_r_err/wtrans_r)**2+
                                                    (np.trapz(integrand_err(lams,'red','specenergy'),lams)/np.trapz(integrand(lams,'red','specenergy'),lams))**2)
                green_gamma_errs[k] = green_gammas[k]*np.sqrt((sphere_flux_err/sphere_flux)**2+(green_width_err/green_width)**2+(wtrans_g_err/wtrans_g)**2+
                                                    (np.trapz(integrand_err(lams,'green','specenergy'),lams)/np.trapz(integrand(lams,'green','specenergy'),lams))**2)
                blue_gamma_errs[k] = blue_gammas[k]*np.sqrt((sphere_flux_err/sphere_flux)**2+(blue_width_err/blue_width)**2+(wtrans_b_err/wtrans_b)**2+
                                                    (np.trapz(integrand_err(lams,'blue','specenergy'),lams)/np.trapz(integrand(lams,'blue','specenergy'),lams))**2)
    
            #Calculate the final radiometric coefficient
            red_coeff = (red_gammas[0]-red_gammas[1])/(red_DNpersec_avg[0]-red_DNpersec_avg[1])
            green_coeff = (green_gammas[0]-green_gammas[1])/(green_DNpersec_avg[0]-green_DNpersec_avg[1])
            blue_coeff = (blue_gammas[0]-blue_gammas[1])/(blue_DNpersec_avg[0]-blue_DNpersec_avg[1])
    
            #Calculate the final radiometric coefficient error
            #Again nasty, but correct
            red_coeff_err = red_coeff*np.sqrt((red_DNpersec_err[0]**2+red_DNpersec_err[1]**2)/(red_DNpersec_avg[0]-red_DNpersec_avg[1])**2+
                                            (red_gamma_errs[0]**2+red_gamma_errs[1]**2)/(red_gammas[0]-red_gammas[1])**2)
            green_coeff_err = green_coeff*np.sqrt((green_DNpersec_err[0]**2+green_DNpersec_err[1]**2)/(green_DNpersec_avg[0]-green_DNpersec_avg[1])**2+
                                            (green_gamma_errs[0]**2+green_gamma_errs[1]**2)/(green_gammas[0]-green_gammas[1])**2)        
            blue_coeff_err = blue_coeff*np.sqrt((blue_DNpersec_err[0]**2+blue_DNpersec_err[1]**2)/(blue_DNpersec_avg[0]-blue_DNpersec_avg[1])**2+
                                            (blue_gamma_errs[0]**2+blue_gamma_errs[1]**2)/(blue_gammas[0]-blue_gammas[1])**2)
    
    
            coeffs = (red_coeff,green_coeff,blue_coeff)
            coeff_errs = (red_coeff_err,green_coeff_err,blue_coeff_err)
            widths = (red_width,green_width,blue_width) 
            width_errs = (red_width_err,green_width_err,blue_width_err)
            
            return flat,coeffs,coeff_errs,widths,width_errs
            
    else:
        return flat
        
        
def calculateDynamicBias(data,thresh=1200,perc_cut=.1):
    '''
    This function will go through the provided data object and find the combination of fluxes and 
    integration times that can be used to calculate the dynamic bias from the difference of frames
    method.  It also checks for saturation using the provided inputs.
    
    Inputs:
    
        data - data parser product.  Image data must be loaded.
        
        thresh - saturation threshold [DN]
        
        perc_cut - percent cut of saturated pixels before a frame is considered unusable
        
    Outputs:
        
        t_Bs - [M x 1200 x 1648] array of calculated dynamic biases.  M is the number of
                possible combinations of integration times and fluxes from the data
                
        params - [M x 4] list of tuples that contain the combination of fluxes and integration
        times corresponding to each dynamic bias frame.  (flux1, flux2, time1, time2)
    '''
    
    from itertools import combinations
    import warnings
    warnings.filterwarnings("ignore")

    #Setup an array to store the results
    t_Bs = []
    params = []

    #First find the unique fluxes in the dataset
    #If passing a temperature dataset, should only be two
    #If passing an ambient dataset, should be eight
    fluxes = np.unique(data['flux'])
    
    #For each combination of fluxes, loop through and find combinations of exposure times
    for (F1,F2) in list(combinations(fluxes,2)):
        
        #Now loop through the combinations of unique exposures
        exps = list(set(np.unique(data['exposure'][np.where(data['flux']==F1)]))&set(np.unique(data['exposure'][np.where(data['flux']==F2)])))
        
        for (t1,t2) in list(combinations(exps,2)):

            #Calculate the frame averages and check for saturation
            DN11 = np.average(data['image'][np.where((data['exposure']==t1) & (data['flux']==F1))],axis=0)
            if len(np.where(DN11>thresh)[0])>perc_cut*1200*1600: continue
            DN12 = np.average(data['image'][np.where((data['exposure']==t1) & (data['flux']==F2))],axis=0)
            if len(np.where(DN12>thresh)[0])>perc_cut*1200*1600: continue
            DN21 = np.average(data['image'][np.where((data['exposure']==t2) & (data['flux']==F1))],axis=0)
            if len(np.where(DN21>thresh)[0])>perc_cut*1200*1600: continue
            DN22 = np.average(data['image'][np.where((data['exposure']==t2) & (data['flux']==F2))],axis=0)
            if len(np.where(DN22>thresh)[0])>perc_cut*1200*1600: continue
 
            delta_DN1 = DN12-DN11
            delta_DN2 = DN22-DN21

            t_Bs.append((t2*delta_DN1-t1*delta_DN2)/(delta_DN2-delta_DN1))
            params.append((F1,F2,t1,t2))
            
    return np.asarray(t_Bs),params
        

def showFlatField(flat,vmin=.8,vmax=1.2,figsize=(12,8)):
    '''
    Function to show the flat field masks.  It is an extremely simple imshow
    command with some basic min/max flags.
    
    Inputs:
        
        flat - derived [m x n] flat field array
        
        vmin - lower threshold for imshow.  Any value < vmin appears blue
        
        vmax - upper threshold for imshow.  Any value > vmax appears red
        
        figsize - size of figure canvas
        
    Output:
        
        Displays the flat field array in a figure of the given size and applying
        the threshold cuts provided.
    '''
    from matplotlib import pyplot as plt
    plt.figure(figsize=figsize)
    plt.imshow(flat,vmin=vmin,vmax=vmax,cmap='jet')
    cbar = plt.colorbar()
    cbar.ax.tick_params(labelsize=32) 
    plt.show()
    

def poorMansFlat(data,filt=None,zoom=None,size=50,thresh=1200,perc_cut=.1,use_dark=False): 
    '''
    Function to calculate a poor man's flat from the data.  For every unique
    combination of filter, zoom, flux, and integration time, a bias corrected
    average frame is calculated, if bias data is available.  If no bias data is
    available, then simply the average frame is used.  A per-scene flat is then 
    generated using the average signal, given in the region determined by the 
    size input.  Any frames flagged as saturated are excluded.
    
    Inputs:
        
        data - data parser product.  Nominally, data from the flat field tests
        should be provided, though a flat can be calculated from any uniformly
        illuminated dataset
        
        filt - filter number to be used.  Can be 0-8.  Because this function
        is designed to take a general dataset, not explicit filter input is
        required.  Defaults to None.
        
        zoom - zoom position in *motor counts*.  This can be found in the 'mc2'
        key of the .png headers. Because this function is designed to take a 
        general dataset, not explicit filter input is required.  Defaults to None.
        
        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
        thresh - threshold above which a pixel will be considered saturated.
        Default is 1200 counts.
        
        perc_cut - percentage of pixels that are permitted to be saturated before
        a frame is discarded.  Default is .1%.
        
        use_dark - flag to use dark frames (same scene integration time, zero flux)
        if these frames are available. Really only applies to the solar filters.
        
    Outputs:
        
        poor_flat - poor man's flat field that simply uses the average of all the
        per-scene flats in the provided dataset.
    '''
       
    import numpy as np
    from itertools import product
    from calgorithms.general import create_pixel_maps
    
    #Create RGB arrays    
    r_img,g_img,b_img = create_pixel_maps('BGGR')  
    
    #Setup a boolean array of the region of interest    
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1))
    r_avg_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1))
    g_avg_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1))
    b_avg_ind = np.where((b_img==1)&(central==1))
    
    #Loop through each combinatoin of filter, zoom, flux, and integration time
    #We include a check to remove zero flux, mainly for the solar darks
    unique_filters = np.unique(data['filter'])
    unique_zooms = np.unique(data['zoom'])
    unique_fluxes = np.unique(data['flux'])
    unique_fluxes = unique_fluxes[np.where(unique_fluxes!=0)]
    unique_exps = np.unique(data['exposure'][np.where(data['exposure']!=0)])
    
    if zoom is None and filt is None:
        combos = product(unique_filters,unique_zooms,unique_fluxes,unique_exps)
    elif zoom is None and filt is not None:
        combos = product([filt],unique_zooms,unique_fluxes,unique_exps)
    elif zoom is not None and filt is not None:
        combos = product([filt],[zoom],unique_fluxes,unique_exps)
    
    #Now loop through the unique scenes and create the per-scene flat    
    flats = []        
    for (filt_,zoom_,flux,exp) in list(combos):        
    
        #Find the indices matching the provided combination of parameters
        scene_ind = np.where((data['filter']==filt_)&(data['flux']==flux)&
                        (data['zoom']==zoom_)&(data['exposure']==exp))[0]
        
        #If no frames found, continue
        if len(scene_ind)==0: continue
    
        #Average scene frames to a master scene
        scene = np.average(data['image'][scene_ind],axis=0)
        
        if use_dark:
            
            #Find the dark inds, if available                    
            dark_ind = np.where((data['filter']==filt_)&(data['flux']==0)&
                            (data['zoom']==zoom_)&(data['exposure']==exp))[0]
            
            #If dark frames are found, subtract from the scene
            if len(dark_ind)>0:
                #Average the dark frames to a master dark
                dark = np.average(data['image'][dark_ind],axis=0)
                scene-=dark     
            
        else:
    
            #Find the bias inds, if available                    
            bias_ind = np.where((data['filter']==filt_)&(data['flux']==flux)&
                            (data['zoom']==zoom_)&(data['exposure']==0))[0]
            
            #If bias frames are found, subtract from the scene
            if len(bias_ind)>0:
                #Average the bias frames to a master bias
                bias = np.average(data['image'][bias_ind],axis=0)
                scene-=bias            
        
        #Calculate the color averages
        r_avg = np.average(scene[r_avg_ind])
        g_avg = np.average(scene[g_avg_ind])
        b_avg = np.average(scene[b_avg_ind])
    
        #Populate the single frame flat
        flat = np.zeros(np.shape(scene))
        flat[r_ind] = r_avg/scene[r_ind]
        flat[g_ind] = g_avg/scene[g_ind]
        flat[b_ind] = b_avg/scene[b_ind]
        flats.append(flat)
    
    #Now take the average of the scenes (regardless of flux or integration time)
    #and use this as the flat field    
    poor_flat = np.average(flats,axis=0)
    
    return poor_flat

    
    
def plotContinuousZoom(data,flux,exps,ref_zoom=100,ref_flux=None,ref_exp=None,size='full',plot=True,fname=None):
    '''
    Function to reduce and plot the continuous zoom data to derive the zoom
    dependent f# of the optics.  f# is assumed to vary quadratically with zoom.
    Counts to EFL use the equation derived from the V&V data.
    
    N.B. Many of the commented lines are for including a scaling factor for the
    transmission of the optics vs zoom as provided by Mike Caplinger.  However,
    as this is believed to already include the f# dependence, it is left out.
    
    Inputs:
        
        data - parse_fm data product of the continuous zoom tests.  As a single
        flux and exposure time are used a single part of the 423TAMBRL [7,8]
        tests can be provided.
        
        flux - the flux at which to do the calculation.  If a single part was used
        there should only be a single valid flux value.
        
        exps - the exposure time at which to do the calculation.  For a single part
        three exposure times (+ bias) were acquired.  Make sure to choose a time
        that does not saturate the detector (i.e. not the max time).
        
        ref - EFL at which to normalize all curves to the vendor provide value.
        100mm is chosen as the one to best match the EQM spectral throughput 
        curves to vendor provided data with the provided f# of 9.112.
        
        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
        fname - filename to save the resulting figure.  A full path must be
        provided - otherwise python will default to the current working directory.
        
    Output:
        
        result - dictionary containing the dark current results
            Keys include:
                ['red']['avg']: [1 x n] array of red pixel average values
                ['red']['err']: [1 x n] array of red pixel errors
                ['green']['avg']: [1 x n] array of green pixel average values
                ['green']['err']: [1 x n] array of green pixel errors
                ['blue']['avg']: [1 x n] array of blue pixel average values
                ['blue']['err']: [1 x n] array of blue pixel errors
                ['zoom']: [1 x n] array of derived EFL values
                ['count']: [1 x n] array of zoom motor count position            
    '''

    
    from calgorithms.general import create_pixel_maps
    import numpy as np
    
    
    #Create color pixel maps
    r_img,g_img,b_img = create_pixel_maps('BGGR')    
    
    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1)&(central==1))
    
    #Loop through one of the fluxes and plots all the average data vs zoom
    ravg = []
    rerr = []
    gavg = []
    gerr = []
    bavg = []
    berr = []
    zooms = []
    counts = []
    
    #Check if provided exposure is a list
    #If it is, use the same integration time for all zoom levels
    if not isinstance(exps, list):
        exps = [exps]*len(np.unique(data['zoom']))
    
    for exp,zoom in zip(exps,np.unique(data['zoom'])):
        
        #Calculate the bias
        bias_inds = np.where((data['exposure']==0)&(data['flux']==flux)&(data['zoom']==zoom))[0]
        if len(bias_inds)==0:
            #Load static bias if no bias frame available (V&V data)
            bias_file = 'bias/'+data['camera'][0]+'7_bias_+25.csv'
            bias = np.loadtxt(os.path.join(datapath,bias_file),delimiter=',')            
        else:
            bias = np.average(data['image'][bias_inds],axis=0)
        
        #Find the flux frames, if greater than 1, average
        flux_inds = np.where((data['exposure']==exp)&(data['flux']==flux)&(data['zoom']==zoom))[0]
        avg = np.average(data['image'][flux_inds],axis=0)
        
        #If scaling to a common flux level
        if ref_flux is not None:
            bias*=(ref_flux/flux)
            avg*=(ref_flux/flux)
            
        #If scaling to a common integration time
        if ref_exp is not None:
            bias*=(ref_exp/exp)
            avg*=(ref_exp/exp)
        
        #Find the per-color averages
        ravg.append(np.average(avg[r_ind]-bias[r_ind]))
        rerr.append(np.std(avg[r_ind]-bias[r_ind]))
        gavg.append(np.average(avg[g_ind]-bias[g_ind]))
        gerr.append(np.std(avg[g_ind]-bias[g_ind]))
        bavg.append(np.average(avg[b_ind]-bias[b_ind]))
        berr.append(np.std(avg[b_ind]-bias[b_ind]))
        
        #Calculate the EFL
        if zoom<1700:
            zooms.append(26.9)
        else:
            zooms.append(round(zoom*.01050524+9.02521884,7))
            
        #Save the zoom motor count    
        counts.append(zoom)
    
    #Sort the data in increasing order of zoom position
    ravg = np.asarray(ravg)[np.argsort(zooms)]
    rerr = np.asarray(rerr)[np.argsort(zooms)]
    gavg = np.asarray(gavg)[np.argsort(zooms)]
    gerr = np.asarray(gerr)[np.argsort(zooms)]
    bavg = np.asarray(bavg)[np.argsort(zooms)]
    berr = np.asarray(berr)[np.argsort(zooms)]
    counts = np.asarray(counts)[np.argsort(zooms)]
    zooms = np.asarray(zooms)[np.argsort(zooms)]
    
    
    #Calculate the change in f# from the change in measured signal
    #We use a reference of the ~100mm zoom position
    
    from scipy.interpolate import interp1d
    
    #Pull reference values
    ref_ind = np.argmin(np.abs(zooms-ref_zoom))
    zoom_ref = zooms[ref_ind]
    ravg_ref = ravg[ref_ind]
    #ravg_ref_err = rerr[ref_ind]
    gavg_ref = gavg[ref_ind]
    #gavg_ref_err = gerr[ref_ind]
    bavg_ref = bavg[ref_ind]
    #bavg_ref_err = berr[ref_ind]
        
    #Determine reference f# - data provided from vendor
    fnum_vs_zoom = np.loadtxt(os.path.join(datapath,'fnum_vs_zoom_v2.csv'),delimiter=',')
    fnum_interp = interp1d(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],kind='quadratic')
    fnum_fit = lambda zoom: np.polyval(np.polyfit(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],2),zoom)
    fnum_ref = fnum_interp(zoom_ref)
    
    #There are two factors to consider when deriving the f# from the counts
    #First is the DN ~ f#^-2 (~ = proportional)
    #Second is that the transmission varies with zoom
    #trans_vs_zoom = np.loadtxt(os.path.join(datapath,'transmission_vs_zoom_cleaned.csv'),delimiter=',')
    #tzoom = trans_vs_zoom[0,1:]
    
    #Determine the scaling factor for the relative change in transmission
    #Here we take the ratio of two transmission curves (references to ~105mm) and use the wavelength average
    '''
    scale = np.average(trans_vs_zoom[1:,1:]/trans_vs_zoom[1:,-1][:,None],axis=0) #Normalized to 105.912mm
    scale_interp = interp1d(tzoom,scale,bounds_error=False,fill_value='extrapolate')
    norm = scale_interp(zoom)/scale_interp(zoom[ref_ind])
    '''
    
    #We can attempt both ways - one just scaling for the square dependence of f#
    #And the other including the additional factor of the decreasing efficiency in transmission
    
    #First without the transmission scaling
    rfnum = fnum_ref*np.sqrt(ravg_ref/ravg)
    rfnum_err = 0.5*rerr/ravg*rfnum
    #rfnum_err = 0.5*rfnum*np.sqrt((ravg_ref_err/ravg_ref)**2+(rerr/ravg)**2)
    gfnum = fnum_ref*np.sqrt(gavg_ref/gavg)
    gfnum_err = 0.5*gerr/gavg*gfnum
    #gfnum_err = 0.5*gfnum*np.sqrt((gavg_ref_err/gavg_ref)**2+(gerr/gavg)**2)
    bfnum = fnum_ref*np.sqrt(bavg_ref/bavg)
    bfnum_err = 0.5*berr/bavg*bfnum
    #bfnum_err = 0.5*bfnum*np.sqrt((bavg_ref_err/bavg_ref)**2+(berr/bavg)**2)
    
    #Now with the transmission scaling
    '''
    rfnum_wt = fnum_ref*np.sqrt(ravg_ref/ravg*norm)
    gfnum_wt = fnum_ref*np.sqrt(gavg_ref/gavg*norm)
    bfnum_wt = fnum_ref*np.sqrt(bavg_ref/bavg*norm)
    '''
    
    if plot:
        from matplotlib import pyplot as plt
        from matplotlib.legend_handler import HandlerTuple
    
        fig,[ax1,ax2] = plt.subplots(1,2,figsize=(18,8))
        
        #Plotting all the lines
        ax1.errorbar(counts,ravg,rerr,color='r',fmt=' ')
        ax1.errorbar(counts,gavg,gerr,color='g',fmt=' ')
        ax1.errorbar(counts,bavg,berr,color='b',fmt=' ')
        l1 = ax2.errorbar(zooms,bfnum,bfnum_err,color='b',fmt='-')[0]
        l2 = ax2.errorbar(zooms,gfnum,gfnum_err,color='g',fmt='-')[0]
        l3 = ax2.errorbar(zooms,rfnum,rfnum_err,color='r',fmt='-')[0]
        #ax2.plot(zoom,rfnum_wt,'r--')
        #ax2.plot(zoom,gfnum_wt,'g--')
        #ax2.plot(zoom,bfnum_wt,'b--',label = 'w/ Transmission')
        
        l4 = ax2.plot(zooms,fnum_fit(zooms),#np.polyval(np.polyfit(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],2),zoom),
                    linewidth=2,color='k')[0]
        l5 = ax2.plot(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],'k--',linewidth=2,label='Vendor Reference')[0]
        #l5 = ax2.plot(zooms,fnum_interp(zooms),'k--',linewidth=2,label='JPL Reference')[0]
        ax2.legend([(l1, l2, l3),l4,l5], ['Measured','Vendor Fit','Vendor Reference'],handler_map={tuple: HandlerTuple(ndivide=None)},
                frameon=False,prop={'size':18})
        ax2.set_title('Derived f# vs Reference',fontsize=24)
        ax2.tick_params(labelsize=18)
        ax2.set_xlabel('Effective Focal Length [mm]',fontsize=24)
        ax2.set_ylabel('Derived f#',fontsize=24)
    
        #Round to nearest hundred of bavg (min) and ravg (max)
        ax1.set_ylim([int(np.floor(0.9*np.min([ravg,gavg,bavg])/100.0))*100,
                        int(np.ceil(1.1*np.max([ravg,gavg,bavg])/100.0))*100])
        ax1.set_xlim([-200,10000])
        ax1.set_title('Observed Counts',fontsize=24)
        ax1.tick_params(labelsize=18)
        ax1.set_xlabel('Motor Position [counts]',fontsize=24)
        ax1.set_ylabel('Data Number',fontsize=24)
        
        ax3 = ax1.twiny()
        ax3.tick_params(labelsize=18,pad=0)
        ax3.set_xlabel('Effective Focal Length [mm]',fontsize=18,labelpad=-40)
        ax3.set_xlim([-200,10000])
        ax3.set_xticks(np.int32([0,1700,2448,3834,5196,6720,8652,9600]))
        ax3.set_xticklabels(['27','27','34','48','63','79','100','110'])
        
        if fname is not None:
            plt.savefig(fname,bbox_inches='tight')
            plt.show()
        else:
            plt.show()
        
    result = {}
    result['red'] = {}
    result['red']['avg'] = ravg
    result['red']['err'] = rerr
    result['red']['fnum'] = rfnum
    result['red']['fnum_err'] = rfnum_err
    result['green'] = {}
    result['green']['avg'] = gavg
    result['green']['err'] = gerr
    result['green']['fnum'] = gfnum
    result['green']['fnum_err'] = gfnum_err
    result['blue'] = {}
    result['blue']['avg'] = bavg
    result['blue']['err'] = berr
    result['blue']['fnum'] = bfnum
    result['blue']['fnum_err'] = bfnum_err
    result['zoom'] = zooms
    result['counts'] = counts
    result['vendor'] = fnum_interp(zooms)
    result['fit'] = fnum_fit(zooms)
    
    return result
    
def plotContinuousZoom_geo(data,ref_zoom=100,plot=True,fname=None):
    '''
    Function to reduce and plot the continuous zoom data to derive the zoom
    dependent f# of the optics from the geometric data.  f# is assumed to vary 
    quadratically with zoom. Counts to EFL use the equation derived from the V&V 
    data. Steps taken by the code are outlined in the calibration notebook.
    
    N.B. Many of the commented lines are for including a scaling factor for the
    transmission of the optics vs zoom as provided by Mike Caplinger.  However,
    as this is believed to already include the f# dependence, it is left out.
    
    Inputs:
        
        data - parse_fm data product of the continuous zoom tests.  As a single
        flux and exposure time are used a single part of the 423TAMBRL [7,8]
        tests can be provided.
        
        ref_zoom - EFL at which to normalize all curves to the vendor provide value.
        100mm is chosen as the one to best match the EQM spectral throughput 
        curves to vendor provided data with the provided f# of 9.112.
        
        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
        fname - filename to save the resulting figure.  A full path must be
        provided - otherwise python will default to the current working directory.
        
    Output:
        
        result - dictionary containing the dark current results
            Keys include:
                ['red']['avg']: [1 x n] array of red pixel average values
                ['red']['err']: [1 x n] array of red pixel errors
                ['green']['avg']: [1 x n] array of green pixel average values
                ['green']['err']: [1 x n] array of green pixel errors
                ['blue']['avg']: [1 x n] array of blue pixel average values
                ['blue']['err']: [1 x n] array of blue pixel errors
                ['zoom']: [1 x n] array of derived EFL values
                ['count']: [1 x n] array of zoom motor count position            
    '''

    
    from calgorithms.general import create_pixel_maps
    from copy import deepcopy as dc
    from scipy.stats import norm
    import numpy as np
    
    #Setup a function to convert counts to zoom in mm
    def zoom2EFL(zoom):
        if zoom<1700:
            return 26.9
        else:
            return round(zoom*.01050524+9.02521884,7)
    
    #Here we find the size and location of the 110mm frame at all other focal lengths
    #OpenCV requires 8-bit images for matchTemplate
    import cv2
    import imutils
    from calgorithms.general import companding
    sub_im = companding(data['image'][-1],0,False,110).astype(np.uint8) #110mm image for sub-image
    EFL_ref = zoom2EFL(data['zoom'][-1])
    
    locs = []
    sizes = []
    for i in range(len(data['image'])):
        companded_data = companding(data['image'][i],0,False,110).astype(np.uint8)
        EFL_ratio = zoom2EFL(data['zoom'][i])/EFL_ref
        resized = imutils.resize(sub_im[:,24:-24], height = int(round(1200*EFL_ratio))) #Scales 110mm to match size at current EFL
        result = cv2.matchTemplate(companded_data,resized,cv2.TM_CCOEFF) #Makes correlation matrix
        (_,_,_,maxLoc) = cv2.minMaxLoc(result) #(x,y) coordinate of corner of 110mm FOV
        locs.append(maxLoc) #Location of 110mm image in FOV
        sizes.append(np.shape(resized)) #Size of 110mm image in FOV
        
    #N.B. We find very consistent center points throughout the dataset (to within ~+/- 5 pixels)
    #This is a very good indication that we are properly finding the FOV in each image
    
    #Create color pixel maps of the sensor
    r_img,g_img,b_img = create_pixel_maps('BGGR')    
    
    #Arrays to store the results
    ravg = []
    rerr = []
    gavg = []
    gerr = []
    bavg = []
    berr = []
    zooms = []
    counts = []
    masks = []
    
    #Load static bias
    bias_file = 'bias/'+data['camera'][0]+'7_bias_+25.csv'
    bias = np.loadtxt(os.path.join(datapath,bias_file),delimiter=',')
    
    #Loop through each frame, load calibrated data, create a mask of 110mm FOV, remove dots, and average
    for i,(fname,zoom) in enumerate(zip(data['fname'],data['zoom'])):
        
        #Load calibrated data. This has been bias subtracted
        #Since radiometric coefficients and integration times are constant for all frames, these will ratio out
        cal = dc(data['image'][i]) - bias #np.load('D:/calibrated_dot/'+fname.split('/')[-1][:-4]+'_cal.npy')
        
        #Generate a mask of the 110mm FOV in the current image
        mask = np.zeros((1200,1648))
        mask[locs[i][1]:locs[i][1]+sizes[i][0],locs[i][0]:locs[i][0]+sizes[i][1]] = 1
        masks.append(mask)
        
        #Find the RGB pixels in the ROI
        r_ind = np.where((r_img==1)&(mask==1))
        g_ind = np.where((g_img==1)&(mask==1))
        b_ind = np.where((b_img==1)&(mask==1))
        
        #Perform the iterative Gaussian fitting for dot removal
        
        #Red
        rvals = cal[r_ind]
        old_rmu,old_rsigma = norm.fit(rvals)
        rmu,rsigma = old_rmu*.9,old_rsigma*.9
        while np.abs(1-(old_rmu/rmu))>.001:
            new_rvals = rvals[np.where((rvals>old_rmu-3*old_rsigma)&(rvals<old_rmu+3*old_rsigma))]
            old_rmu,old_rsigma = dc(rmu),dc(rsigma)
            rmu,rsigma = norm.fit(new_rvals)
        ravg.append(rmu)
        rerr.append(rsigma)
    
        #Green
        gvals = cal[g_ind]
        old_gmu,old_gsigma = norm.fit(gvals)
        gmu,gsigma = old_gmu*.9,old_gsigma*.9
        while np.abs(1-(old_gmu/gmu))>.001:
            new_gvals = gvals[np.where((gvals>old_gmu-3*old_gsigma)&(gvals<old_gmu+3*old_gsigma))]
            old_gmu,old_gsigma = dc(gmu),dc(gsigma)
            gmu,gsigma = norm.fit(new_gvals)
        gavg.append(gmu)
        gerr.append(gsigma)
    
        #Blue
        bvals = cal[b_ind]
        old_bmu,old_bsigma = norm.fit(bvals)
        bmu,bsigma = old_bmu*.9,old_bsigma*.9
        while np.abs(1-(old_bmu/bmu))>.001:
            new_bvals = bvals[np.where((bvals>old_bmu-3*old_bsigma)&(bvals<old_bmu+3*old_bsigma))]
            old_bmu,old_bsigma = dc(bmu),dc(bsigma)
            bmu,bsigma = norm.fit(new_bvals)
        bavg.append(bmu)
        berr.append(bsigma)
        
        #Calculate the EFL
        if zoom<1700:
            zooms.append(26.9)
        else:
            zooms.append(round(zoom*.01050524+9.02521884,7))
    
        #Save the zoom motor count    
        counts.append(zoom)
    
    #Sort the data in increasing order of zoom position
    ravg = np.asarray(ravg)[np.argsort(zooms)]
    rerr = np.asarray(rerr)[np.argsort(zooms)]
    gavg = np.asarray(gavg)[np.argsort(zooms)]
    gerr = np.asarray(gerr)[np.argsort(zooms)]
    bavg = np.asarray(bavg)[np.argsort(zooms)]
    berr = np.asarray(berr)[np.argsort(zooms)]
    counts = np.asarray(counts)[np.argsort(zooms)]
    zooms = np.asarray(zooms)[np.argsort(zooms)]
    
    #Calculate the change in f# from the change in measured signal
    
    from scipy.interpolate import interp1d
    
    #Pull reference values
    ref_ind = np.argmin(np.abs(zooms-ref_zoom))
    zoom_ref = zooms[ref_ind]
    ravg_ref = ravg[ref_ind]
    gavg_ref = gavg[ref_ind]
    bavg_ref = bavg[ref_ind]
    
    #Determine reference f# - data provided by JPL
    fnum_vs_zoom = np.loadtxt(os.path.join(datapath,'fnum_vs_zoom_v2.csv'),delimiter=',')
    fnum_interp = interp1d(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],kind='quadratic')
    fnum_fit = lambda zoom: np.polyval(np.polyfit(fnum_vs_zoom[:,0],fnum_vs_zoom[:,1],2),zoom)
    fnum_ref = fnum_interp(zoom_ref)
    
    
    #First without the transmission scaling
    rfnum = fnum_ref*np.sqrt(ravg_ref/ravg)
    rfnum_err = 0.5*rerr/ravg*rfnum
    gfnum = fnum_ref*np.sqrt(gavg_ref/gavg)
    gfnum_err = 0.5*gerr/gavg*gfnum
    bfnum = fnum_ref*np.sqrt(bavg_ref/bavg)
    bfnum_err = 0.5*berr/bavg*bfnum
    
    #Now with the transmission scaling
    '''
    rfnum_wt = fnum_ref*np.sqrt(ravg_ref/ravg*norm)
    gfnum_wt = fnum_ref*np.sqrt(gavg_ref/gavg*norm)
    bfnum_wt = fnum_ref*np.sqrt(bavg_ref/bavg*norm)
    '''
    
    if plot:
        from matplotlib import pyplot as plt
        from matplotlib.legend_handler import HandlerTuple
    
        fig,[ax1,ax2] = plt.subplots(1,2,figsize=(18,8))
        
        #Plotting all the lines
        ax1.errorbar(counts,ravg,rerr,color='r',fmt=' ')
        ax1.errorbar(counts,gavg,gerr,color='g',fmt=' ')
        ax1.errorbar(counts,bavg,berr,color='b',fmt=' ')
        l1 = ax2.errorbar(zooms,bfnum,bfnum_err,color='b',fmt='-')[0]
        l2 = ax2.errorbar(zooms,gfnum,gfnum_err,color='g',fmt='-')[0]
        l3 = ax2.errorbar(zooms,rfnum,rfnum_err,color='r',fmt='-')[0]
        #ax2.plot(zoom,rfnum_wt,'r--')
        #ax2.plot(zoom,gfnum_wt,'g--')
        #ax2.plot(zoom,bfnum_wt,'b--',label = 'w/ Transmission')
        #l4 = ax2.plot(zooms,fnum_fit(zooms),
        #            linewidth=2,color='k')[0]
        l5 = ax2.plot(zooms,fnum_interp(zooms),'k--',linewidth=2)[0]
        ax2.legend([(l1, l2, l3),l5], ['Measured','Synopsis Model'],handler_map={tuple: HandlerTuple(ndivide=None)},
                frameon=False,prop={'size':18})
        ax2.set_title('Derived f# vs Reference',fontsize=24)
        ax2.tick_params(labelsize=18)
        ax2.set_xlabel('Effective Focal Length [mm]',fontsize=24)
        ax2.set_ylabel('Derived f#',fontsize=24)
    
        #Round to nearest hundred of bavg (min) and ravg (max)
        ax1.set_ylim([int(np.floor(0.9*np.min(bavg)/100.0))*100,
                        int(np.ceil(1.1*np.max(ravg)/100.0))*100])
        ax1.set_xlim([-200,10000])
        ax1.set_title('Observed Counts',fontsize=24)
        ax1.tick_params(labelsize=18)
        ax1.set_xlabel('Motor Position [counts]',fontsize=24)
        ax1.set_ylabel('Data Number',fontsize=24)
        
        ax3 = ax1.twiny()
        ax3.tick_params(labelsize=18,pad=0)
        ax3.set_xlabel('Effective Focal Length [mm]',fontsize=18,labelpad=-40)
        ax3.set_xlim([-200,10000])
        ax3.set_xticks(np.int32([0,1700,2448,3834,5196,6720,8652,9600]))
        ax3.set_xticklabels(['27','27','34','48','63','79','100','110'])
        
        if fname is not None:
            plt.savefig(fname,bbox_inches='tight')
            plt.show()
        else:
            plt.show()
        
    result = {}
    result['red'] = {}
    result['red']['avg'] = ravg
    result['red']['err'] = rerr
    result['red']['fnum'] = rfnum
    result['red']['fnum_err'] = rfnum_err
    result['green'] = {}
    result['green']['avg'] = gavg
    result['green']['err'] = gerr
    result['green']['fnum'] = gfnum
    result['green']['fnum_err'] = gfnum_err
    result['blue'] = {}
    result['blue']['avg'] = bavg
    result['blue']['err'] = berr
    result['blue']['fnum'] = bfnum
    result['blue']['fnum_err'] = bfnum_err
    result['zoom'] = zooms
    result['counts'] = counts
    result['vendor'] = fnum_interp(zooms)
    result['fit'] = fnum_fit(zooms)
    
    return result
