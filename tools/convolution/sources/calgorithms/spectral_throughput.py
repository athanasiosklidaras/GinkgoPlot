'''
This module contains the functions that will be used for the spectral throughput
validation.

This module includes the following:
    findSpectralData
    showSpectralData
    calcSpectralProfile
    calcProfileStats
    
Created On: Long Ago
Created By: Paul Corlies

Last Edited On: June 16th, 2019
Last Edited By: Paul Corlies

Updates:
    
    April 26th, 2019 - Added some comments to the code
    
    June 19th, 2019 - Update the code to include flats, dynamic monochromator
    files, and improved plotting/saving of the data
    
    August 22nd, 2019 - included error in the analysis
    
    October 28th, 2019 - included function to calculate HWHM and leakage.  Also
    upated the format of how the results are stored, using nesting dictionaries.
'''

import numpy as np
import os
from calgorithms.general import create_pixel_maps
from scipy.interpolate import interp1d
from skimage.morphology import binary_closing

datapath  = os.getenv('CALDATAPATH')
    
def findSpectralData(data,filt=None,slit=None,thresh=400,satcut=1500,mono_file='mono_scan_g123_300nm_1100nm_2nm_190507_0733.TRQ',correct_flat=False,include_arr=False):
    '''
    This function will loop through the provided data and create a dictionary
    output for the relative response of the RGB channels as a function of wavelength.
    This function should be run individually for each filter - do NOT pass data
    for multiple filters simultaneously, unless the filt input is provided.
    
    N.B. There are commented lines that will include returning the entire
    array of observed data - not just the averaged profiles.  They are commented
    out for now, though, for ease of data processing.
    
    Inputs:
        
        data - data parser product of the desired frames.  Generally, this should
        be a selection of parts [#1,#2] - where # is the corresponding filter number.
        
        filt - single digit input to state the filter to be analyzed.  If only a
        single filter part set is loaded, then this can be left as None.
        
        bbox - the user provided bounding box determined by loading an image of
        the slit in the Jupyter notebook.  Coordinates are [X0,X1,Y0,Y1]
        
        satcut - the value of the uncompanded DN counts to flag as saturated.
        1500 is a good value determined from EQM testing.  As the script is
        designed to expose to 70% full well, this should be OK
        
        mono_file - monochromator input file name for correction of the monochromator
        response function
        
        correct_flat - flag to include the flat field correction or not.  All flat
        fields are assumed at 100mm.
        
    Outputs:
        
        result - dictionary containing the dark current results
            Keys include:
                wavelength: [1 x n] array of wavelengths
                correction: [1 x n] array of monochromator response
                r_trans: [1 x m] array of relative responses of the monochromator
                for the red filter
                g_trans: [1 x m] array of relative responses of the monochromator
                for the red filter
                b_trans: [1 x m] array of relative responses of the monochromator
                for the red filter
                grating: [n x m] array of 'G123' or 'G3' depending on the grating
                setup of the monochromator
                band: [1 x n] array of 'IN' or 'OUT' strings to flag which data
                is in and out of band
            
    '''
    
    #Create the RGB arrays
    r_img,g_img,b_img = create_pixel_maps('BGGR')
    
    #Find the slit from a threshold algorithm
    if slit is None:
        avg = np.nanmean(data['image'],axis=(1,2))
        ind = avg.argmax() #index of brightest frame
        slit = np.zeros(np.shape(data['image'][0]))
        slit[np.where(data['image'][ind]>thresh)]=1
        slit = binary_closing(slit,selem=[[1,1],[1,1]])
    else:
        pass
    
    #Because the data is loaded flipped, we use the flipped position from the
    #store subimg offsets.  We also note a flip in (x,y) loading into Python.    
    sy = 1648-data['sx'][0]
    sx = 1200-data['sy'][0]
    r_subimg = r_img[sx-slit.shape[0]:sx,sy-slit.shape[1]:sy]
    r_ind = np.where((r_subimg==1)&(slit==1))   
    g_subimg = g_img[sx-slit.shape[0]:sx,sy-slit.shape[1]:sy]
    g_ind = np.where((g_subimg==1)&(slit==1)) 
    b_subimg = b_img[sx-slit.shape[0]:sx,sy-slit.shape[1]:sy]
    b_ind = np.where((b_subimg==1)&(slit==1))  
    
    #Find the corresponding flat and correct data.  If the flat is not
    #found, then nothing is done.
    if correct_flat:
        try:
            flat_file = data['camera'][0]+str(int(data['filter'][0]))+'_8652.csv'
            flat = np.loadtxt(os.path.join(datapath,'flats',flat_file),delimiter=',')
            flat_subimg = flat[sx-slit.shape[0]:sx,sy-slit.shape[1]:sy]
        except:
            flat_subimg = np.ones((slit.shape[0],slit.shape[1]))
                  
    #Now we loop through and pull the average response of each colored pixel
    #correct for integration time and plot the normalized spectral curve    
    r_trans = []
    r_trans_err = []
    g_trans = []
    g_trans_err = []
    b_trans = []
    b_trans_err = []
    lams = []
    gratings = []
    bands = []
    
    #Extra lists to store complete arrays, if desired
    if include_arr:
        r_arr = []
        g_arr = []
        b_arr = []
    
    
    #We loop through each grating
    for grating in ['G123','G2','G3']:
        
        #And loop through in and out of band
        for band in ['IN','OUT']:
            
            
            #If no filter provided then only two parts should have been given
            if filt is None:
                inds = np.where((~np.isnan(data['wavelength']))&(data['autoexposure']=='0')&
                                (data['band']==band)&(data['grating']==grating))        
            
            #If a filter is given, then find the data for that filter
            else:
                inds = np.where((data['filter']==filt)&(~np.isnan(data['wavelength']))&(data['grating']==grating)&
                                                    (data['autoexposure']=='0')&(data['band']==band))
            
            #Create a new smaller dictionary of the subset of data to use
            updated_data =  {key:data[key][inds] for key in data.keys()}
            
            #Determine the unique wavelengths for the provided filters
            wavelength = np.unique(updated_data['wavelength'])
    
            
            #Loop through each wavelength, find the associated bias frames,
            #subtract, normalize for integration time and store the average RGB 
            #values across the slight
            for wave in wavelength:
            
                #Load the bias frames for this wavelength
                bias_inds = np.where((updated_data['exposure']==0)&(updated_data['wavelength']==wave))[0]
                if len(bias_inds)==0:
                    continue
                bias = [updated_data['image'][ind] for ind in bias_inds]
                bias_avg = np.nanmean(bias,axis=0)
                bias_err = np.nanstd(bias,axis=0)
            
                #Load the slit image data
                data_inds = np.where((updated_data['exposure']!=0)&(updated_data['wavelength']==wave))[0]
                if len(data_inds)==0:
                    continue
                    
                #Correct for the flat, if desired
                #We scale by integration time here to get proper error estimates
                if correct_flat:
                    temp_data = [updated_data['image'][ind]/flat_subimg-bias_avg for ind in data_inds]
                else:
                    temp_data = [updated_data['image'][ind]-bias_avg for ind in data_inds]
                
                #Now average the frames together
                #Error in the std of frames seems low (i.e. <photon noise)
                #Therefore, we will use sqrt(S) for the error estimate
                temp_avg = np.nanmean(temp_data,axis=0) 
                temp_err = np.sqrt(np.nanstd(temp_data,axis=0)**2+bias_err**2)
                
                '''
                The next few lines will perform:
                    
                    1) A check if >10 pixels in the slit are saturated
                    2) Bias subtraction on a per-color basis
                    3) Normalization of integration time
                    
                The final averaged result, per wavelength, will be stored in an
                array for the spectral response function
                '''
                
                #Perform above steps for R pixels
                #We have to re-introduce the integration time scaling factor for the saturation check
                if len(np.where(temp_avg[r_ind[0],r_ind[1]]>satcut)[0])>10:
                    r_trans.append(np.nan)
                    r_trans_err.append(np.nan)
                    
                    if include_arr:
                        r_arr.append(np.ones((int(temp_avg.shape[0]/2),int(temp_avg.shape[1]/2)))*np.nan)
                else:
                    
                    #Determine the signal per ms
                    r_vals = temp_avg[r_ind[0],r_ind[1]]/updated_data['exposure'][data_inds[0]]
                    
                    #Using photon noise for error
                    #Here we ignore read noise, but it can be included easily
                    r_errs = np.sqrt(r_vals)
                    r_trans.append(np.nansum(r_vals*r_errs)/np.nansum(r_errs))
                    r_trans_err.append(np.sqrt(1./np.nansum(1./r_errs**2)))
                    
                    #Using measured standard deviation
                    #r_errs = temp_err[r_ind[0],r_ind[1]]/updated_data['exposure'][data_inds[0]]
                    #r_trans.append(np.nansum(r_vals*r_errs)/np.nansum(r_errs))
                    #r_trans_err.append(np.sqrt(1./np.nansum(1./r_errs**2)))
                    
                    if include_arr:
                        r_arr.append((temp_avg[np.where(r_subimg==1)]/updated_data['exposure'][data_inds[0]]).reshape(int(temp_avg.shape[0]/2),int(temp_avg.shape[1]/2)))
                
                #Perform above steps for G pixels
                if len(np.where(temp_avg[g_ind[0],g_ind[1]]>satcut)[0])>10:
                    g_trans.append(np.nan)
                    g_trans_err.append(np.nan)
                    
                    if include_arr:
                        g_arr.append(np.ones((int(temp_avg.shape[0]),int(temp_avg.shape[1]/2)))*np.nan)
                else:
                    
                    #Determine the signal per ms
                    g_vals = temp_avg[g_ind[0],g_ind[1]]/updated_data['exposure'][data_inds[0]]
                    
                    #Using photon noise for error
                    #Here we ignore read noise, but it can be included easily
                    g_errs = np.sqrt(g_vals)
                    g_trans.append(np.nansum(g_vals*g_errs)/np.nansum(g_errs))
                    g_trans_err.append(np.sqrt(1./np.nansum(1./g_errs**2)))
                    
                    #Using measured standard deviation
                    #g_errs = temp_err[g_ind[0],g_ind[1]]/updated_data['exposure'][data_inds[0]]
                    #g_trans.append(np.nansum(g_vals*g_errs)/np.nansum(g_errs))
                    #g_trans_err.append(np.sqrt(1./np.nansum(1./g_errs**2)))
                    
                    if include_arr:
                        g_arr.append((temp_avg[np.where(g_subimg==1)]/updated_data['exposure'][data_inds[0]]).reshape(int(temp_avg.shape[0]),int(temp_avg.shape[1]/2)))
                    
                #Perform above steps for B pixels
                if len(np.where(temp_avg[b_ind[0],b_ind[1]]>satcut)[0])>10:
                    b_trans.append(np.nan)
                    b_trans_err.append(np.nan)
                    
                    if include_arr:
                        b_arr.append(np.ones((int(temp_avg.shape[0]/2),int(temp_avg.shape[1]/2)))*np.nan)
                else:
                    
                    #Determine the signal per ms
                    b_vals = temp_avg[b_ind[0],b_ind[1]]/updated_data['exposure'][data_inds[0]]
                    
                    #Using photon noise for error
                    #Here we ignore read noise, but it can be included easily
                    b_errs = np.sqrt(b_vals)
                    b_trans.append(np.nansum(b_vals*b_errs)/np.nansum(b_errs))
                    b_trans_err.append(np.sqrt(1./np.nansum(1./b_errs**2)))
                                        
                    #Using the measured standard deviation
                    #b_errs = temp_err[b_ind[0],b_ind[1]]/updated_data['exposure'][data_inds[0]]
                    #b_trans.append(np.nansum(b_vals*b_errs)/np.nansum(b_errs))
                    #b_trans_err.append(np.sqrt(1./np.nansum(1./b_errs**2)))
                    
                    if include_arr:
                        b_arr.append((temp_avg[np.where(b_subimg==1)]/updated_data['exposure'][data_inds[0]]).reshape(int(temp_avg.shape[0]/2),int(temp_avg.shape[1]/2)))
                                    
                #Finally save the wavelength, grating, and band values
                #These are not wavelength dependent
                lams.append(wave)
                gratings.append(grating)
                bands.append(band)     
    
    #Finally, we will sort the data in increasing wavelength (it is not necessarily found in order)
    sorted_ind = sorted(range(len(lams)), key=lambda ind: lams[ind])
    
    #Load the reference mono scan
    mono = np.loadtxt(os.path.join(datapath,mono_file),delimiter=',')
    mono_interp = interp1d(mono[:,0],mono[:,1]/np.max(mono[:,1]),bounds_error=False,fill_value=np.inf)

    #Generate the array of correction values based off of the grating for 
    #each wavelength.  Note, there could be duplicate wavelengths at different
    #gratings depending on the IN/OUT of band scans
    correction = []
    for i in range(len(lams)):
        correction.append(mono_interp(lams[i]*1e-9))
    
    #Save the final result
    result = {}
    result['raw_wave'] = np.asarray(lams)[sorted_ind]
    result['red'] = {}
    result['correction'] = np.asarray(correction)[sorted_ind]
    result['red']['raw'] = np.asarray(r_trans)[sorted_ind]/result['correction']
    result['red']['raw_err'] = np.asarray(r_trans_err)[sorted_ind]/result['correction']
    result['green'] = {}
    result['green']['raw'] = np.asarray(g_trans)[sorted_ind]/result['correction']
    result['green']['raw_err'] = np.asarray(g_trans_err)[sorted_ind]/result['correction']
    result['blue'] = {}
    result['blue']['raw'] = np.asarray(b_trans)[sorted_ind]/result['correction']
    result['blue']['raw_err'] = np.asarray(b_trans_err)[sorted_ind]/result['correction']
    result['band'] = np.asarray(bands)[sorted_ind]
    result['grating'] = np.asarray(gratings)[sorted_ind]
    result['camera'] = np.asarray([data['camera'][0]]*len(lams))
    result['filter'] = np.asarray([data['filter'][0]]*len(lams))
    result['slit'] = slit
    if correct_flat: result['flat'] = flat_subimg
    
    if include_arr:
        result['red']['arr'] = np.asarray(r_arr)[sorted_ind]/result['correction'][:,None,None]
        result['green']['arr'] = np.asarray(g_arr)[sorted_ind]/result['correction'][:,None,None]
        result['blue']['arr'] = np.asarray(b_arr)[sorted_ind]/result['correction'][:,None,None]
        
    return result
    
def showSpectralData(results):
    '''
    Function to plot the spectral response functions corrected for the monochromator
    response function.  The inputs of this can be any combination of result 
    dictionaries from the findSpectralData function.

    Inputs:
        
        results - [1 x n] list of results from the findSpectralData function, 
        passed simply as a list of dictionaries
        
    Outputs:
        
        Generates a figure plotting the results of the provided filter dictionaries.
        Profiles taken with the G123 profile are plotted in solid lines.
        Profiles taken with the G3 profile are plotted as dashed lines.
    '''
    
    from matplotlib import pyplot as plt
    from scipy.interpolate import interp1d

    fig,ax = plt.subplots(figsize=(12,8))

    #Loop through each result object that is provided
    for result in results:
    
        #Annoyingly need to find all the independent non-nan indices for plotting
        rg123_in = np.where(~np.isnan(result['red']['raw'])&(result['grating']=='G123')&(result['band']=='IN'))
        rg123_out = np.where(~np.isnan(result['red']['raw'])&(result['grating']=='G123')&(result['band']=='OUT'))
        gg123_in = np.where(~np.isnan(result['green']['raw'])&(result['grating']=='G123')&(result['band']=='IN'))
        gg123_out = np.where(~np.isnan(result['green']['raw'])&(result['grating']=='G123')&(result['band']=='OUT'))
        bg123_in = np.where(~np.isnan(result['blue']['raw'])&(result['grating']=='G123')&(result['band']=='IN'))
        bg123_out = np.where(~np.isnan(result['blue']['raw'])&(result['grating']=='G123')&(result['band']=='OUT'))
        
        #Grating 2/3
        rg23_in = np.where(~np.isnan(result['red']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='IN'))
        rg23_out = np.where(~np.isnan(result['red']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='OUT'))
        gg23_in = np.where(~np.isnan(result['green']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='IN'))
        gg23_out = np.where(~np.isnan(result['green']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='OUT'))
        bg23_in = np.where(~np.isnan(result['blue']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='IN'))
        bg23_out = np.where(~np.isnan(result['blue']['raw'])&((result['grating']=='G2')|(result['grating']=='G3'))&(result['band']=='OUT'))
    
        #Include in and out band
        ax.errorbar(result['raw_wave'][rg123_in],result['red']['raw'][rg123_in],result['red']['raw_err'][rg123_in],color='r',linestyle='-',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][gg123_in],result['green']['raw'][gg123_in],result['red']['raw_err'][gg123_in],color='g',linestyle='-',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][bg123_in],result['blue']['raw'][bg123_in],result['red']['raw_err'][bg123_in],color='b',linestyle='-',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][rg23_in],result['red']['raw'][rg23_in],result['red']['raw_err'][rg23_in],color='r',linestyle='--',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][gg23_in],result['green']['raw'][gg23_in],result['red']['raw_err'][gg23_in],color='g',linestyle='--',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][bg23_in],result['blue']['raw'][bg23_in],result['red']['raw_err'][bg23_in],color='b',linestyle='--',linewidth=3,marker='o')

        ax.errorbar(result['raw_wave'][rg123_out],result['red']['raw'][rg123_out],result['red']['raw_err'][rg123_out],color='r',linestyle='-',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][gg123_out],result['green']['raw'][gg123_out],result['red']['raw_err'][gg123_out],color='g',linestyle='-',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][bg123_out],result['blue']['raw'][bg123_out],result['red']['raw_err'][bg123_out],color='b',linestyle='-',linewidth=3,marker='o')    
        ax.errorbar(result['raw_wave'][rg23_out],result['red']['raw'][rg23_out],result['red']['raw_err'][rg23_out],color='r',linestyle='--',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][gg23_out],result['green']['raw'][gg23_out],result['red']['raw_err'][gg23_out],color='g',linestyle='--',linewidth=3,marker='o')
        ax.errorbar(result['raw_wave'][bg23_out],result['blue']['raw'][bg23_out],result['red']['raw_err'][bg23_out],color='b',linestyle='--',linewidth=3,marker='o')


    
    #Some final basic formatting
    ax.set_xlabel('Wavelength [nm]',fontsize=28)
    ax.set_ylabel('Response [DN/s]',fontsize=28)
    ax.tick_params(labelsize=22)
    ax.set_title('OUT and IN Band',fontsize=32)
    plt.show()
        
def calcSpectralProfile(result,filt=None):
    '''
    Function to calculate the spectral profile and save the result in the appropriate 
    directory to be used by other functions (such as the radiometric coefficients).
    
    Inputs:
        
        result - outpupt dictionary from the findSpectralData script
        
        fname - the NAME of the filter, with corresponding camera prefix. i.e. L#/R3
                Files are saved as "filt"_trans.csv
        
    Outputs:
        
        There is no output, but the input result is updated to include the profile
        
        If a filename is provided, also save the spectral data in a file in :
            
        C:/Users/cornell/Mastcam-Z/calgorithms/refdata/profiles
        
        with a file of [7 x n] size, where n is the number of wavelengths
        
        Four columns are:
            0 - wavelength
            1 - R pixel relative response
            2 - R pixel relative error
            3 - G pixel relative response
            4 - G pixel relative error
            5 - B pixel relative response
            6 - B pixel relative error
    '''
    
    #Setup arrays to store results
    r_trans = []
    r_trans_err = []
    g_trans = []
    g_trans_err = []
    b_trans = []
    b_trans_err = []
    
    #Find the unique wavelengths
    unique_wave = np.unique(result['raw_wave'])
    
    #Loop through each unique wavelength and correct for the monochromator
    #Append to a list to be saved after
    for wave in unique_wave:
        
        #Find IN and OUT band images
        ind_in = np.where((result['raw_wave']==wave)&(result['band']=='IN'))[0]
        ind_out = np.where((result['raw_wave']==wave)&(result['band']=='OUT'))[0]
        
        #Now populate the vectors - in band are perferred to out of band
        if len(ind_in)!=0:
            r_trans.append(result['red']['raw'][ind_in])
            g_trans.append(result['green']['raw'][ind_in])
            b_trans.append(result['blue']['raw'][ind_in])
            r_trans_err.append(result['red']['raw_err'][ind_in])
            g_trans_err.append(result['green']['raw_err'][ind_in])
            b_trans_err.append(result['blue']['raw_err'][ind_in])
        else:
            r_trans.append(result['red']['raw'][ind_out])
            g_trans.append(result['green']['raw'][ind_out])
            b_trans.append(result['blue']['raw'][ind_out])            
            r_trans_err.append(result['red']['raw_err'][ind_out])
            g_trans_err.append(result['green']['raw_err'][ind_out])
            b_trans_err.append(result['blue']['raw_err'][ind_out]) 
            
    
    #Update the result object to include the profile
    #We normalize the profile to a max of 1
    result['profile_wave'] = unique_wave
    result['red'].update({'profile' : np.squeeze(r_trans)/np.nanmax(r_trans),
                          'profile_err' : np.squeeze(r_trans_err)/np.nanmax(r_trans)})
    result['green'].update({'profile' : np.squeeze(g_trans)/np.nanmax(g_trans),
                            'profile_err' : np.squeeze(g_trans_err)/np.nanmax(g_trans)})
    result['blue'].update({'profile' : np.squeeze(b_trans)/np.nanmax(b_trans),
                           'profile_err' : np.squeeze(b_trans_err)/np.nanmax(b_trans)})
    

    #If filter name provided, save the data as a .csv
    if filt is not None:
        
        #Store results into a single array
        profile = np.zeros((len(unique_wave),7))
        profile[:,0] = result['profile_wave']*1e-9
        profile[:,1] = result['red']['profile']
        profile[:,2] = result['red']['profile_err']
        profile[:,3] = result['green']['profile']
        profile[:,4] = result['green']['profile_err']
        profile[:,5] = result['blue']['profile']
        profile[:,6] = result['blue']['profile_err']
        
        #And save the profile to a text file
        np.savetxt(os.path.join(datapath,'profiles/'+filt+'_trans.csv'),profile,delimiter=',')
        
    
def calcProfileStats(result,average=False,select=['red','green','blue']):
    '''
    Function to calculate the HWHM of the measured profiles as well as measure
    the out of band leakage for the profiles.  
    
    N.B. Error in the leakage is not included for now, but could be done so easily
    by interpolating the error vector and propogating the integration errors.
    
    Inputs:
        
        result - result object from findSpectralData.  If it has not been processed
        through calcSpectralProfile, that will be done first.
        
        average_RGB - if True, an averaged central wavelength, HWHM, and out of band
        leakage will also be calculated.
        
        select - provide the colors over which to calculate the average.  Default is
        to average over all three colors (RGB).
        
    Outputs:
        
        No explicit outputs, but the result object is updated with per-color 
        central wavelength, HWHM and out of band leakage.  Average values are
        also saved, if requested.
    '''
    
    from scipy.interpolate import interp1d
    from scipy.integrate import quad
    
    #First check if the input has been processed through calcSpectralProfile
    if 'profile' not in result['red'].keys():
        calcSpectralProfile(result)

    #Find non-NaN wavelengths for the profile
    #This is really only an issue for a saturate final frame at 1098nm for R0
    #But we use it for all filters to be safe
    r_ind = np.where(~np.isnan(result['red']['profile']))[0]
    g_ind = np.where(~np.isnan(result['green']['profile']))[0]
    b_ind = np.where(~np.isnan(result['blue']['profile']))[0]
    
    #For better readability below, pull the wavelength from the result
    wave = result['profile_wave']
    wave_hires  = np.linspace(np.min(wave),np.max(wave),10000)
    
    #Generate interpolations for each color, which will be used to determine
    #the HWHM as well as for the integration of out of band leakage
    r_interp = interp1d(wave[r_ind],result['red']['profile'][r_ind],bounds_error=False,fill_value=0)
    g_interp = interp1d(wave[g_ind],result['green']['profile'][g_ind],bounds_error=False,fill_value=0)
    b_interp = interp1d(wave[b_ind],result['blue']['profile'][b_ind],bounds_error=False,fill_value=0)

    
    
    #Next find the HWHM for each filter
    r_HWHM_ind = np.where(r_interp(wave_hires)>=.5)
    r_HWHM = (np.max(wave_hires[r_HWHM_ind])-np.min(wave_hires[r_HWHM_ind]))/2
    r_center = (np.max(wave_hires[r_HWHM_ind])+np.min(wave_hires[r_HWHM_ind]))/2
    result['red'].update({'HWHM' : r_HWHM,
                          'center' : r_center})
    g_HWHM_ind = np.where(g_interp(wave_hires)>=.5)
    g_HWHM = (np.max(wave_hires[g_HWHM_ind])-np.min(wave_hires[g_HWHM_ind]))/2
    g_center = (np.max(wave_hires[g_HWHM_ind])+np.min(wave_hires[g_HWHM_ind]))/2
    result['green'].update({'HWHM' : g_HWHM,
                            'center' : g_center})
    b_HWHM_ind = np.where(b_interp(wave_hires)>=.5)
    b_HWHM = (np.max(wave_hires[b_HWHM_ind])-np.min(wave_hires[b_HWHM_ind]))/2
    b_center = (np.max(wave_hires[b_HWHM_ind])+np.min(wave_hires[b_HWHM_ind]))/2
    result['blue'].update({'HWHM' : b_HWHM,
                           'center' : b_center})
    
    '''
    Now find the out of band leakage - it's a bit annoying, but I'm too lazy
    to figure out a more efficient way.  The general steps include:
        
        1) Find the index of the profile maximum
        2) Find the closest indices above/below this index that drop <1%
           This will be considered the in-band region
        3) Integrate the out of band regions above and below the bandpass
        4) Integrate the in band region (again defined by the 1% cutoff)
        5) Save the ratio of the out of band to in band integrals as the leakage 
    '''
    
    if 'red' in select:
        r_max_ind = result['red']['profile'][r_ind].argmax()
        r_ind_max = np.where(result['red']['profile'][r_ind]<.01)[0][np.where(result['red']['profile'][r_ind]<.01)[0] > r_max_ind].min()
        r_ind_min = np.where(result['red']['profile'][r_ind]<.01)[0][np.where(result['red']['profile'][r_ind]<.01)[0] < r_max_ind].max()
        r_out = quad(r_interp,wave[np.min(r_ind)],wave[r_ind_min])[0]+\
                quad(r_interp,wave[r_ind_max],wave[np.max(r_ind)])[0]
        r_in = quad(r_interp,wave[r_ind_min],wave[r_ind_max])[0]
        result['red'].update({'leakage' : r_out/r_in})
    
    if 'green' in select:
        g_max_ind = result['green']['profile'][g_ind].argmax()
        g_ind_max = np.where(result['green']['profile'][g_ind]<.01)[0][np.where(result['green']['profile'][g_ind]<.01)[0] > g_max_ind].min()
        g_ind_min = np.where(result['green']['profile'][g_ind]<.01)[0][np.where(result['green']['profile'][g_ind]<.01)[0] < g_max_ind].max()
        g_out = quad(g_interp,wave[np.min(g_ind)],wave[g_ind_min])[0]+\
                quad(g_interp,wave[g_ind_max],wave[np.max(g_ind)])[0]
        g_in = quad(g_interp,wave[g_ind_min],wave[g_ind_max])[0]
        result['green'].update({'leakage' : g_out/g_in})
    
    if 'blue' in select:
        b_max_ind = result['blue']['profile'][b_ind].argmax()
        b_ind_max = np.where(result['blue']['profile'][b_ind]<.01)[0][np.where(result['blue']['profile'][b_ind]<.01)[0] > b_max_ind].min()
        b_ind_min = np.where(result['blue']['profile'][b_ind]<.01)[0][np.where(result['blue']['profile'][b_ind]<.01)[0] < b_max_ind].max()
        b_out = quad(b_interp,wave[np.min(b_ind)],wave[b_ind_min])[0]+\
                quad(b_interp,wave[b_ind_max],wave[np.max(b_ind)])[0]
        b_in = quad(b_interp,wave[b_ind_min],wave[b_ind_max])[0]
        result['blue'].update({'leakage' : b_out/b_in})
    
    #If average over bands or selecting a single band, store the result
    if average:
        avg_center = sum(result[color]['center'] for color in select)/len(select)
        avg_HWHM = sum(result[color]['HWHM'] for color in select)/len(select)
        avg_leakage = sum(result[color]['leakage'] for color in select)/len(select)
        result.update({'center' : avg_center,
                       'HWHM' : avg_HWHM,
                       'leakage' : avg_leakage})
                       